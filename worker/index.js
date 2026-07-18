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

function cacheableFetch(url, ttl, accept = "application/json") {
  return fetch(url, {
    headers: { "user-agent": "KakaoPayAX/1.0 public-data-prototype", accept },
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
  const rawPoints = timestamps.map((timestamp, index) => ({
    timestamp: finite(timestamp), close: finite(quote.close?.[index]), high: finite(quote.high?.[index]), low: finite(quote.low?.[index]),
  })).filter((point) => point.timestamp && point.close !== null);
  if (!rawPoints.length) throw new Error("EMPTY_MARKET_DATA");
  const sortedCloses = rawPoints.map((point) => point.close).sort((a, b) => a - b);
  const medianClose = sortedCloses[Math.floor(sortedCloses.length / 2)];
  const cleanedPoints = rawPoints.filter((point) => point.close >= medianClose * 0.55 && point.close <= medianClose * 1.45);
  const points = cleanedPoints.length >= Math.min(8, rawPoints.length) ? cleanedPoints : rawPoints;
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

function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

function xmlTag(block, tag) {
  const match = String(block || "").match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return decodeXml(match?.[1]).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function parseGoogleNews(xml, limit = 6) {
  const seen = new Set();
  return (String(xml || "").match(/<item>[\s\S]*?<\/item>/gi) || []).map((block) => {
    const publisher = xmlTag(block, "source") || "출처 미표시";
    const rawTitle = xmlTag(block, "title");
    const suffix = ` - ${publisher}`;
    const title = rawTitle.endsWith(suffix) ? rawTitle.slice(0, -suffix.length) : rawTitle;
    const url = xmlTag(block, "link");
    const published = Date.parse(xmlTag(block, "pubDate"));
    return {
      title: title.slice(0, 240), url, publisher: publisher.slice(0, 100),
      publishedAt: Number.isFinite(published) ? new Date(published).toISOString() : null,
      status: "PUBLIC_HEADLINE",
    };
  }).filter((item) => item.title && item.url.startsWith("https://") && !seen.has(item.url) && seen.add(item.url)).slice(0, limit);
}

async function newsSnapshot(symbol, name) {
  const normalized = cleanSymbol(symbol);
  const queryName = String(name || normalized).trim().slice(0, 80);
  const source = `https://news.google.com/rss/search?q=${encodeURIComponent(`${queryName} when:7d`)}&hl=ko&gl=KR&ceid=KR%3Ako`;
  const response = await cacheableFetch(source, 300, "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8");
  if (!response.ok) throw new Error(`NEWS_HTTP_${response.status}`);
  const items = parseGoogleNews(await response.text());
  return {
    symbol: normalized, queryName, provider: "Google News public RSS",
    providerNotice: "최근 7일의 제목·출처·시각을 사용합니다. 기사 제목만으로 가격 영향을 확정하지 않습니다.",
    sourceUrl: source,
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
  let decisionType = "우선순위 판단";
  let actionLabel = "오늘의 우선순위";
  let actionValue = "기준 먼저 설정";
  let nextCheck = "매수 금액과 정리 수량을 각각 정한 뒤 다시 확인";
  let actionPlan;
  if (dilemma === "entry") {
    decisionType = "매수 판단";
    if (weight >= 25) {
      timing = "ENTER_WAIT"; timingLabel = "지금은 새로 사기보다 기다릴 때예요";
      actionLabel = "오늘 추가 매수"; actionValue = "0원 · 보류"; nextCheck = "종목 비중이 25% 아래로 내려오면 다시 확인";
    } else if (Math.abs(day) >= 5) {
      timing = "ENTER_WAIT"; timingLabel = "오늘은 변동이 커서 진입을 미룰 때예요";
      actionLabel = "오늘 추가 매수"; actionValue = "0원 · 보류"; nextCheck = "당일 변동폭이 5% 안으로 줄면 다시 확인";
    } else {
      stance = "BUY_CHECK"; timing = "ENTER_SPLIT"; timingLabel = "진입한다면 한 번보다 3번 분할이 기본안이에요";
      const first = Math.max(0, Math.floor(cash / 3 / 10000) * 10000);
      actionLabel = "첫 확인 금액"; actionValue = `${first.toLocaleString("ko-KR")}원 · 1/3`; nextCheck = "첫 구간 뒤 가격과 새 기사를 다시 확인";
    }
    actionPlan = [`추가 가능 금액 ${Math.round(cash).toLocaleString("ko-KR")}원을 넘기지 않아요.`, "진입한다면 총액을 3번으로 나누고 첫 주문 뒤 다시 확인해요.", "주문 직전 최신 호가와 새 공시를 확인해요."];
  } else if (dilemma === "exit") {
    decisionType = "매도 판단";
    const trim = Math.max(1, Math.round(shares * 0.25));
    if (weight >= 25) { stance = "SELL_CHECK"; timing = "EXIT_PARTIAL"; timingLabel = `전량보다 ${trim.toLocaleString("ko-KR")}주부터 점검해요`; actionLabel = "먼저 검토할 수량"; actionValue = `${trim.toLocaleString("ko-KR")}주 · 25%`; nextCheck = "정리 뒤 종목 비중과 새 악재를 다시 확인"; }
    else { timing = "EXIT_WAIT"; timingLabel = "가격만 보고 팔기보다 보유 이유를 점검할 때예요"; actionLabel = "오늘 정리 수량"; actionValue = "0주 · 유지"; nextCheck = "보유 이유를 깨는 새 공시가 나오면 다시 확인"; }
    actionPlan = ["보유 이유를 깨뜨린 새 소식이 있는지 확인해요.", `정리가 필요하면 보유 ${Math.round(shares).toLocaleString("ko-KR")}주 중 약 ${trim.toLocaleString("ko-KR")}주부터 검토해요.`, "전량 판단 전 종목 비중과 최신 호가를 다시 확인해요."];
  } else if (weight >= 25) {
    stance = "SELL_CHECK"; timing = "BOTH_REBALANCE"; timingLabel = "지금은 신규 매수보다 기존 비중 정리가 먼저예요";
    const trim = Math.max(1, Math.round(shares * 0.25));
    actionValue = `매수 보류 → ${trim.toLocaleString("ko-KR")}주 점검`; nextCheck = "비중을 25% 아래로 낮춘 뒤 진입 여부 재검토";
    actionPlan = ["현재 종목 비중이 25%를 넘으므로 오늘 추가 매수는 보류해요.", `비중을 줄인다면 보유 ${Math.round(shares).toLocaleString("ko-KR")}주 중 약 ${trim.toLocaleString("ko-KR")}주부터 검토해요.`, "종목 비중이 25% 아래로 내려오고 새 공시를 확인한 뒤 다시 판단해요."];
  } else {
    timingLabel = "오늘은 주문보다 매수·매도 기준을 하나씩 정할 때예요";
    actionValue = "주문 보류 · 기준 2개";
    actionPlan = ["감당 가능한 최대 종목 비중을 먼저 정해요.", "추가 매수 금액과 일부 정리 수량을 따로 적어요.", "둘 중 하나만 오늘 실행하고 나머지는 보류해요."];
  }
  const newsItems = Array.isArray(payload.news?.items) ? payload.news.items : [];
  const newsCount = newsItems.length;
  return {
    mode: "rule_fallback", opening: timingLabel,
    observation: `당일 변동은 ${day >= 0 ? "+" : ""}${day.toFixed(2)}%, 최근 5일 범위 위치는 ${position.toFixed(1)}%입니다.`,
    question: "이 기본안과 다른 결정을 하려면 어떤 근거가 달라졌는지 먼저 확인할까요?",
    guardrail: "공개 시세는 참고용입니다. 실제 주문 전 최신 호가와 수량을 다시 확인하세요.",
    stance, confidence: "LOW", timing, timingLabel, decisionType, actionLabel, actionValue, nextCheck,
    portfolioDiagnosis: returnPct === null ? "포트폴리오 손익을 계산할 정보가 부족해요." : `현재 ${Math.round(shares).toLocaleString("ko-KR")}주 · 평균단가 ${Math.round(average).toLocaleString("ko-KR")}원 · 종목 비중 ${weight.toFixed(1)}%입니다. 평가손익률은 ${returnPct >= 0 ? "+" : ""}${returnPct.toFixed(1)}%입니다.`,
    marketDiagnosis: `당일 변동은 ${day >= 0 ? "+" : ""}${day.toFixed(2)}%, 최근 5일 범위 위치는 ${position.toFixed(1)}%입니다.`,
    newsDiagnosis: newsCount ? `최근 기사 ${newsCount}건 확인 · ${String(newsItems[0]?.title || "").slice(0, 90)}` : "관련 최신 기사를 확보하지 못해 뉴스 영향은 UNKNOWN입니다.",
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
    confidence: { type: "string", enum: ["LOW", "MEDIUM", "HIGH"] },
    portfolioInsight: { type: "string", maxLength: 90 },
    marketInsight: { type: "string", maxLength: 90 },
    newsInsight: { type: "string", maxLength: 110 },
    riskNote: { type: "string", maxLength: 90 },
  },
  required: ["confidence", "portfolioInsight", "marketInsight", "newsInsight", "riskNote"],
};

async function aiReport(payload, env) {
  const fallback = deterministicReport(payload);
  if (!env.OPENAI_API_KEY) return deterministicReport(payload, "OPENAI_API_KEY가 없어 로컬 분석을 사용했어요.");
  const compact = {
    intent: payload.intent || {}, portfolio: payload.portfolio || {},
    market: { symbol: payload.market?.symbol, market: payload.market?.market, derived: payload.market?.derived },
    news: { provider: payload.news?.provider, items: (payload.news?.items || []).slice(0, 6).map(({ title, publisher, publishedAt, url }) => ({ title, publisher, publishedAt, url })) },
  };
  const prompt = `초보 투자자의 주문 직전 리포트에 들어갈 근거 4줄만 작성한다. 서버가 계산한 DECISION은 바꾸지 말고 설명만 한다. 사용자의 dilemma가 entry면 매수 관점, exit면 매도 관점, all이면 우선순위 관점으로 서로 다르게 쓴다. portfolioInsight는 비중·손익, marketInsight는 당일 변동·5일 위치, newsInsight는 실제 헤드라인의 의미와 한계, riskNote는 다시 확인할 조건을 각각 한 문장으로 쓴다. 각 문장은 한국어 55자 안팎으로 짧게 쓴다. 헤드라인만으로 가격 원인을 단정하지 않는다. 없는 정보는 UNKNOWN이라고 쓴다. 주문 명령·목표가·예측·수익 보장은 쓰지 않는다.\nDECISION:\n${JSON.stringify({ dilemma: compact.intent.dilemma, timing: fallback.timing, label: fallback.timingLabel, action: fallback.actionValue })}\nDATA:\n${JSON.stringify(compact)}`;
  try {
    const model = env.OPENAI_MODEL || "gpt-5.6-luna";
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model, store: false, input: prompt,
        reasoning: { effort: "low" }, max_output_tokens: 650,
        text: { verbosity: "low", format: { type: "json_schema", name: "timing_report", strict: true, schema: REPORT_SCHEMA } },
      }), signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`OPENAI_HTTP_${response.status}`);
    const result = await response.json();
    const outputText = result.output_text || (result.output || []).flatMap((item) => item.content || []).filter((item) => item.type === "output_text").map((item) => item.text).join("");
    const report = JSON.parse(String(outputText || "").replace(/^```(?:json)?\s*|\s*```$/gi, ""));
    for (const key of ["portfolioInsight", "marketInsight", "newsInsight", "riskNote"]) report[key] = sanitizeText(report[key]);
    return {
      ...fallback, mode: "ai", model, confidence: report.confidence,
      portfolioDiagnosis: report.portfolioInsight,
      marketDiagnosis: report.marketInsight,
      newsDiagnosis: report.newsInsight,
      riskNote: report.riskNote,
    };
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
      newsProvider: "Google News public RSS", aiMode: Boolean(env.OPENAI_API_KEY),
      aiModel: env.OPENAI_API_KEY ? (env.OPENAI_MODEL || "gpt-5.6-luna") : null,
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

export const __test = { deterministicReport, sanitizeText, cleanSymbol, parseGoogleNews };
