const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

const ALLOWED_TIMINGS = {
  entry: new Set(["ENTER_SPLIT", "ENTER_WAIT", "INSUFFICIENT"]),
  exit: new Set(["EXIT_PARTIAL", "EXIT_WAIT", "INSUFFICIENT"]),
  all: new Set(["BOTH_REBALANCE", "BOTH_WAIT", "INSUFFICIENT"]),
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function finite(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function round(value, digits = 4) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function cleanSymbol(value) {
  const symbol = String(value || "").trim().toUpperCase();
  if (!/^[A-Z0-9.^=-]{1,20}$/.test(symbol)) throw new Error("INVALID_SYMBOL");
  return symbol;
}

function cacheableFetch(url, ttl) {
  return fetch(url, {
    headers: { "user-agent": "KakaoPayAX/1.0 public-data-prototype", accept: "application/json" },
    cf: { cacheEverything: true, cacheTtl: ttl },
  });
}

async function marketSnapshot(symbol) {
  const normalized = cleanSymbol(symbol);
  const source = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(normalized)}?range=5d&interval=15m&includePrePost=false&events=div%2Csplits`;
  const response = await cacheableFetch(source, 60);
  if (!response.ok) throw new Error(`MARKET_HTTP_${response.status}`);
  const payload = await response.json();
  const result = payload?.chart?.result?.[0];
  if (!result) throw new Error("EMPTY_MARKET_DATA");
  const meta = result.meta || {};
  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const points = timestamps.map((timestamp, index) => ({
    timestamp: finite(timestamp), close: finite(quote.close?.[index]), high: finite(quote.high?.[index]), low: finite(quote.low?.[index]),
  })).filter((point) => point.timestamp && point.close !== null);
  if (!points.length) throw new Error("EMPTY_MARKET_DATA");
  const latest = points.at(-1);
  const price = finite(meta.regularMarketPrice, latest.close);
  const previousClose = finite(meta.chartPreviousClose, finite(meta.previousClose));
  const change = previousClose ? price - previousClose : null;
  const highs = points.map((point) => point.high).filter(Number.isFinite);
  const lows = points.map((point) => point.low).filter(Number.isFinite);
  const fiveDayHigh = highs.length ? Math.max(...highs) : Math.max(...points.map((point) => point.close));
  const fiveDayLow = lows.length ? Math.min(...lows) : Math.min(...points.map((point) => point.close));
  const rangePositionPct = fiveDayHigh === fiveDayLow ? 50 : ((price - fiveDayLow) / (fiveDayHigh - fiveDayLow)) * 100;
  const latestDay = new Date(latest.timestamp * 1000).toISOString().slice(0, 10);
  const session = points.filter((point) => new Date(point.timestamp * 1000).toISOString().slice(0, 10) === latestDay);
  const sessionHighs = session.map((point) => point.high).filter(Number.isFinite);
  const sessionLows = session.map((point) => point.low).filter(Number.isFinite);
  const marketTime = finite(meta.regularMarketTime, latest.timestamp);
  const ageSeconds = Math.max(0, Math.round(Date.now() / 1000 - marketTime));
  return {
    symbol: meta.symbol || normalized,
    provider: "Yahoo Finance public chart",
    providerNotice: "공개 데이터는 지연·오류·정정될 수 있으며 주문 화면의 정보와 다를 수 있습니다.",
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(normalized)}`,
    fetchedAt: new Date().toISOString(), cache: "EDGE",
    market: {
      price: round(price), previousClose: round(previousClose), change: round(change),
      changePct: previousClose ? round((change / previousClose) * 100) : null,
      currency: meta.currency || "", exchange: meta.exchangeName || meta.fullExchangeName || "",
      instrumentType: meta.instrumentType || "EQUITY", timezone: meta.exchangeTimezoneName || "UTC",
      asOf: new Date(marketTime * 1000).toISOString(), ageSeconds,
      freshness: ageSeconds <= 1200 ? "RECENT" : "DELAYED_OR_CLOSED",
    },
    derived: {
      sessionHigh: round(sessionHighs.length ? Math.max(...sessionHighs) : price),
      sessionLow: round(sessionLows.length ? Math.min(...sessionLows) : price),
      fiveDayHigh: round(fiveDayHigh), fiveDayLow: round(fiveDayLow),
      fiveDayChangePct: points[0].close ? round((price / points[0].close - 1) * 100) : null,
      rangePositionPct: round(rangePositionPct, 2), pointCount: points.length,
    },
    series: points.slice(-96).map((point) => ({ t: point.timestamp * 1000, v: round(point.close) })),
  };
}

function safeNewsUrl(item) {
  const candidates = [item?.clickThroughUrl?.url, item?.canonicalUrl?.url, item?.link];
  return candidates.find((value) => typeof value === "string" && value.startsWith("https://")) || "";
}

async function newsSnapshot(symbol, name) {
  const normalized = cleanSymbol(symbol);
  const queryName = String(name || normalized).trim().slice(0, 80);
  const source = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(normalized)}&quotesCount=1&newsCount=8&enableFuzzyQuery=false`;
  const response = await cacheableFetch(source, 300);
  if (!response.ok) throw new Error(`NEWS_HTTP_${response.status}`);
  const payload = await response.json();
  const seen = new Set();
  const items = (payload.news || []).map((item) => ({
    title: String(item.title || "").replace(/\s+/g, " ").trim().slice(0, 240),
    url: safeNewsUrl(item), publisher: String(item.publisher || "출처 미표시").slice(0, 100),
    publishedAt: item.providerPublishTime ? new Date(item.providerPublishTime * 1000).toISOString() : null,
    status: "PUBLIC_HEADLINE",
  })).filter((item) => item.title && item.url && !seen.has(item.url) && seen.add(item.url)).slice(0, 6);
  return {
    symbol: normalized, queryName, provider: "Yahoo Finance public search",
    providerNotice: "제목·출처·시각만 전달합니다. 기사 내용이나 가격 영향은 확인되지 않았습니다.",
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(normalized)}/news`,
    fetchedAt: new Date().toISOString(), cache: "EDGE", items, articles: items, count: items.length,
  };
}

function deterministicReport(payload, reason = "") {
  const intent = payload.intent || {};
  const portfolio = payload.portfolio || {};
  const market = payload.market || {};
  const info = market.market || {};
  const derived = market.derived || {};
  const dilemma = intent.dilemma || (intent.side === "buy" ? "entry" : "exit");
  const shares = finite(portfolio.holdingShares, 0);
  const average = finite(portfolio.averagePrice, 0);
  const weight = finite(portfolio.stockWeightPct, 0);
  const cash = finite(portfolio.availableCash, 0);
  const price = finite(info.price, 0);
  const day = finite(info.changePct, 0);
  const position = finite(derived.rangePositionPct, 0);
  const returnPct = average > 0 ? ((price - average) / average) * 100 : null;
  let stance = "WAIT_CHECK";
  let timing = "BOTH_WAIT";
  let timingLabel = "매수·매도보다 내 기준을 먼저 세울 구간이에요";
  let actionPlan;
  if (dilemma === "entry") {
    if (weight >= 25) {
      timing = "ENTER_WAIT"; timingLabel = "지금은 추가 매수보다 종목 비중을 낮추는 게 먼저예요";
    } else if (Math.abs(day) >= 5) {
      timing = "ENTER_WAIT"; timingLabel = "오늘은 변동이 커서 신규 매수 보류가 기본안이에요";
    } else {
      stance = "BUY_CHECK"; timing = "ENTER_SPLIT"; timingLabel = "진입한다면 한 번보다 3번 분할이 기본안이에요";
    }
    actionPlan = [`추가 가능 금액 ${Math.round(cash).toLocaleString("ko-KR")}원을 넘기지 않아요.`, "진입한다면 총액을 3번으로 나누고 첫 주문 뒤 다시 확인해요.", "주문 직전 최신 호가와 새 공시를 확인해요."];
  } else if (dilemma === "exit") {
    if (weight >= 25) { stance = "SELL_CHECK"; timing = "EXIT_PARTIAL"; timingLabel = "전량보다 일부 비중 정리를 먼저 검토할 구간이에요"; }
    else { timing = "EXIT_WAIT"; timingLabel = "가격 급변만으로 팔기보다 보유 이유 확인이 먼저예요"; }
    const trim = Math.max(1, Math.round(shares * 0.25));
    actionPlan = ["보유 이유를 깨뜨린 새 소식이 있는지 확인해요.", `정리가 필요하면 보유 ${Math.round(shares).toLocaleString("ko-KR")}주 중 약 ${trim.toLocaleString("ko-KR")}주부터 검토해요.`, "전량 판단 전 종목 비중과 최신 호가를 다시 확인해요."];
  } else if (weight >= 25) {
    stance = "SELL_CHECK"; timing = "BOTH_REBALANCE"; timingLabel = "지금은 신규 매수보다 기존 비중 정리가 먼저예요";
    const trim = Math.max(1, Math.round(shares * 0.25));
    actionPlan = ["현재 종목 비중이 25%를 넘으므로 오늘 추가 매수는 보류해요.", `비중을 줄인다면 보유 ${Math.round(shares).toLocaleString("ko-KR")}주 중 약 ${trim.toLocaleString("ko-KR")}주부터 검토해요.`, "종목 비중이 25% 아래로 내려오고 새 공시를 확인한 뒤 다시 판단해요."];
  } else {
    actionPlan = ["감당 가능한 최대 종목 비중을 먼저 정해요.", "추가 매수 금액과 일부 정리 수량을 따로 적어요.", "둘 중 하나만 오늘 실행하고 나머지는 보류해요."];
  }
  const newsCount = Array.isArray(payload.news?.items) ? payload.news.items.length : 0;
  return {
    mode: "rule_fallback", opening: timingLabel,
    observation: `당일 변동은 ${day >= 0 ? "+" : ""}${day.toFixed(2)}%, 최근 5일 범위 위치는 ${position.toFixed(1)}%입니다.`,
    question: "이 기본안과 다른 결정을 하려면 어떤 근거가 달라졌는지 먼저 확인할까요?",
    guardrail: "공개 시세는 참고용입니다. 실제 주문 전 최신 호가와 수량을 다시 확인하세요.",
    stance, confidence: "LOW", timing, timingLabel,
    portfolioDiagnosis: returnPct === null ? "포트폴리오 손익을 계산할 정보가 부족해요." : `현재 ${Math.round(shares).toLocaleString("ko-KR")}주 · 평균단가 ${Math.round(average).toLocaleString("ko-KR")}원 · 종목 비중 ${weight.toFixed(1)}%입니다. 평가손익률은 ${returnPct >= 0 ? "+" : ""}${returnPct.toFixed(1)}%입니다.`,
    marketDiagnosis: `당일 변동은 ${day >= 0 ? "+" : ""}${day.toFixed(2)}%, 최근 5일 범위 위치는 ${position.toFixed(1)}%입니다.`,
    newsDiagnosis: newsCount ? `최신 공개 헤드라인 ${newsCount}건을 확인했지만 제목만으로 가격 원인을 확정하지 않아요.` : "최신 공개 헤드라인을 확보하지 못해 뉴스 영향은 UNKNOWN입니다.",
    whyNow: ["포트폴리오 비중과 현재 손익을 먼저 반영했어요.", "가격과 뉴스는 보조 근거로 사용했어요."],
    steps: actionPlan, actionPlan, riskFlags: ["공개 시세 지연 가능", "실시간 호가 미연결", "뉴스 제목만 확인"],
    watchFor: ["새 공시·실적", "종목 비중 변화", "가격 급변"], fallbackReason: reason,
  };
}

function sanitizeText(value) {
  return String(value || "")
    .replace(/(?:지금|당장)\s*(?:사세요|매수하세요)/g, "지금은 매수 조건을 확인해요")
    .replace(/(?:지금|당장)\s*(?:파세요|매도하세요)/g, "지금은 매도 조건을 확인해요")
    .replace(/매수(?:하)?세요|사세요/g, "매수 조건을 확인해요")
    .replace(/매도(?:하)?세요|파세요/g, "매도 조건을 확인해요")
    .replace(/수익.{0,6}보장(?:합니다|해요|됩니다)?/g, "미래 수익을 확정할 수 없어요");
}

const REPORT_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    opening: { type: "string" }, observation: { type: "string" }, question: { type: "string" }, guardrail: { type: "string" },
    stance: { type: "string", enum: ["SELL_CHECK", "WAIT_CHECK", "BUY_CHECK", "INSUFFICIENT"] },
    confidence: { type: "string", enum: ["LOW", "MEDIUM", "HIGH"] },
    timing: { type: "string", enum: ["ENTER_SPLIT", "ENTER_WAIT", "EXIT_PARTIAL", "EXIT_WAIT", "BOTH_REBALANCE", "BOTH_WAIT", "INSUFFICIENT"] },
    timingLabel: { type: "string" }, portfolioDiagnosis: { type: "string" }, marketDiagnosis: { type: "string" }, newsDiagnosis: { type: "string" },
    whyNow: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 },
    steps: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 },
    actionPlan: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 },
    riskFlags: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 },
    watchFor: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 },
  },
  required: ["opening", "observation", "question", "guardrail", "stance", "confidence", "timing", "timingLabel", "portfolioDiagnosis", "marketDiagnosis", "newsDiagnosis", "whyNow", "steps", "actionPlan", "riskFlags", "watchFor"],
};

async function aiReport(payload, env) {
  const fallback = deterministicReport(payload);
  if (!env.OPENAI_API_KEY) return deterministicReport(payload, "OPENAI_API_KEY가 없어 로컬 분석을 사용했어요.");
  const compact = {
    intent: payload.intent || {}, portfolio: payload.portfolio || {},
    market: { symbol: payload.market?.symbol, market: payload.market?.market, derived: payload.market?.derived },
    news: { provider: payload.news?.provider, items: (payload.news?.items || []).slice(0, 6).map(({ title, publisher, publishedAt, url }) => ({ title, publisher, publishedAt, url })) },
  };
  const prompt = `당신은 초보 투자자의 주문 직전 판단을 돕는 한국어 AI 동반자다. 포트폴리오의 보유 수량, 평균단가, 종목 비중, 가용 현금을 가장 먼저 반영하고 당일 변동, 최근 가격 위치, 뉴스 헤드라인을 보조 근거로 사용한다. 매수 우선, 매도 우선, 관망 중 어디에 가까운지 흐리지 말고 말한다. timingLabel은 지금 무엇이 먼저인지 짧고 단호하게 쓴다. actionPlan은 결론과 절대 모순되면 안 되며 입력된 금액과 수량을 사용한 세 단계로 쓴다. 헤드라인만으로 가격 원인을 확정하지 않는다. 데이터에 없으면 UNKNOWN이라고 쓴다. 실제 주문 명령, 목표가 지시, 미래 가격 예측, 수익 보장은 하지 않는다. '사세요, 파세요, 매수하세요, 매도하세요, 추천합니다, 수익 보장' 표현은 출력하지 않는다.\nDATA:\n${JSON.stringify(compact)}`;
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: env.OPENAI_MODEL || "gpt-5.6-terra", store: false, input: prompt,
        reasoning: { effort: "low" }, max_output_tokens: 2400,
        text: { format: { type: "json_schema", name: "timing_report", strict: true, schema: REPORT_SCHEMA } },
      }), signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new Error(`OPENAI_HTTP_${response.status}`);
    const result = await response.json();
    const outputText = result.output_text || (result.output || []).flatMap((item) => item.content || []).filter((item) => item.type === "output_text").map((item) => item.text).join("");
    const report = JSON.parse(String(outputText || "").replace(/^```(?:json)?\s*|\s*```$/gi, ""));
    for (const key of ["opening", "observation", "question", "guardrail", "timingLabel", "portfolioDiagnosis", "marketDiagnosis", "newsDiagnosis"]) report[key] = sanitizeText(report[key]);
    for (const key of ["whyNow", "steps", "actionPlan", "riskFlags", "watchFor"]) report[key] = (report[key] || []).map(sanitizeText);
    const dilemma = payload.intent?.dilemma;
    const concentrated = finite(payload.portfolio?.stockWeightPct, 0) >= 25;
    if (!ALLOWED_TIMINGS[dilemma]?.has(report.timing) || concentrated) {
      report.stance = fallback.stance; report.timing = fallback.timing; report.timingLabel = fallback.timingLabel; report.actionPlan = fallback.actionPlan;
    }
    return { mode: "ai", model: env.OPENAI_MODEL || "gpt-5.6-terra", ...report };
  } catch (error) {
    return deterministicReport(payload, `AI 연결 오류로 로컬 분석을 사용했어요: ${error.name}`);
  }
}

async function readJson(request) {
  const length = finite(request.headers.get("content-length"), 0);
  if (length > 32768) throw new Error("BODY_TOO_LARGE");
  return request.json();
}

async function api(request, env, url) {
  try {
    if (url.pathname === "/api/health") return json({
      ok: true, runtime: "Cloudflare Workers", marketProvider: "Yahoo Finance public chart",
      newsProvider: "Yahoo Finance public search", aiMode: Boolean(env.OPENAI_API_KEY),
      aiModel: env.OPENAI_API_KEY ? (env.OPENAI_MODEL || "gpt-5.6-terra") : null,
      cacheTtlSeconds: 60, newsCacheTtlSeconds: 300,
    });
    if (url.pathname === "/api/market" && request.method === "GET") return json({ ok: true, data: await marketSnapshot(url.searchParams.get("symbol")) });
    if (url.pathname === "/api/news" && request.method === "GET") return json({ ok: true, data: await newsSnapshot(url.searchParams.get("symbol"), url.searchParams.get("name")) });
    if (url.pathname === "/api/companion" && request.method === "POST") return json({ ok: true, data: await aiReport(await readJson(request), env) });
    return json({ ok: false, error: { code: "NOT_FOUND", message: "API 경로를 찾지 못했어요." } }, 404);
  } catch (error) {
    const invalid = ["INVALID_SYMBOL", "BODY_TOO_LARGE"].includes(error.message);
    return json({ ok: false, error: { code: error.message || "INTERNAL_ERROR", message: invalid ? "요청 값을 확인해주세요." : "공개 데이터를 처리하지 못했어요." } }, invalid ? 400 : 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return api(request, env, url);
    const asset = await env.ASSETS.fetch(request);
    const response = new Response(asset.body, asset);
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(key, value);
    return response;
  },
};

export const __test = { deterministicReport, sanitizeText, cleanSymbol };
