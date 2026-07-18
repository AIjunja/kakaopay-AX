(function () {
  'use strict';

  const behaviorEngine = window.OrderPacerBehavior;
  const planEngine = window.OrderPacerEngine;
  const params = new URLSearchParams(window.location.search);
  const state = {
    name: (params.get('name') || '삼성전자').slice(0, 30),
    symbol: (params.get('symbol') || '005930.KS').toUpperCase().slice(0, 20),
    side: null,
    dilemma: null,
    portfolio: {
      holdingShares: params.has('holding') && Number(params.get('holding')) >= 0 ? Number(params.get('holding')) : 38,
      averagePrice: Number(params.get('average')) > 0 ? Number(params.get('average')) : 210000,
      stockWeightPct: params.has('weight') && Number(params.get('weight')) >= 0 ? Number(params.get('weight')) : 32,
      availableCash: params.has('cash') && Number(params.get('cash')) >= 0 ? Number(params.get('cash')) : 10000000,
      riskStyle: 'balanced',
      horizon: 'one_year'
    },
    reason: null,
    evidenceFocus: null,
    decisionChoice: null,
    buyTotal: Number(params.get('amount')) > 0 ? Number(params.get('amount')) : 10000000,
    sellTotal: Number(params.get('shares')) > 0 ? Math.floor(Number(params.get('shares'))) : 100,
    market: null,
    marketError: null,
    news: null,
    newsError: null,
    companion: null,
    health: null,
    currentView: 'chart',
    nudgeDismissed: false,
    behavior: null,
    planChoice: null
  };

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

  function escapeHTML(value) {
    return String(value == null ? '' : value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  async function fetchJSON(url, options = {}) {
    const response = await fetch(url, { cache: 'no-store', ...options });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok === false) {
      const error = new Error(payload.error?.message || `HTTP ${response.status}`);
      error.code = payload.error?.code || 'REQUEST_FAILED';
      throw error;
    }
    return payload;
  }

  function formatPrice(value, currency = 'USD') {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    try {
      return new Intl.NumberFormat('ko-KR', {
        style: 'currency', currency: currency || 'USD',
        maximumFractionDigits: currency === 'KRW' ? 0 : 2
      }).format(number);
    } catch (_) {
      return `${number.toLocaleString('ko-KR')} ${currency || ''}`.trim();
    }
  }

  function formatPercent(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return `${number > 0 ? '+' : ''}${number.toFixed(2)}%`;
  }

  function formatAsOf(value) {
    if (!value) return '기준 시각 미확인';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '기준 시각 미확인';
    return new Intl.DateTimeFormat('ko-KR', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(date);
  }

  function formatNewsTime(value) {
    if (!value) return '시각 미확인';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '시각 미확인';
    const hours = Math.max(0, Math.floor((Date.now() - date.getTime()) / 3600000));
    if (hours < 1) return '1시간 이내';
    if (hours < 24) return `${hours}시간 전`;
    return `${Math.floor(hours / 24)}일 전`;
  }

  function setIdentity() {
    $('#stock-name').textContent = state.name;
    $('#stock-symbol').textContent = state.symbol;
    $('#nudge-stock').textContent = state.name;
    $('#nudge-title').innerHTML = `<b>${escapeHTML(state.name)}</b>, 주문 버튼 앞에서 멈췄나요?`;
    $('#coach-title').textContent = `${state.name} 주문 동반자`;
    $('#info-symbol').textContent = `${state.symbol} · EQUITY`;
    if ($('#holding-symbol-name')) $('#holding-symbol-name').textContent = state.name;
    if ($('#holding-symbol-code')) $('#holding-symbol-code').textContent = state.symbol;
    if ($('#market-badge')) $('#market-badge').textContent = state.symbol.endsWith('.KS') ? 'KRX' : state.symbol.endsWith('.KQ') ? 'KOSDAQ' : 'NASDAQ';
    document.title = `주문 전 구조대 · ${state.name}`;
  }

  function chartGeometry(series) {
    const points = (series || []).filter((item) => Number.isFinite(Number(item.v))).slice(-90);
    if (points.length < 2) return null;
    const values = points.map((item) => Number(item.v));
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    const span = maximum - minimum || 1;
    const width = 420;
    const top = 22;
    const bottom = 232;
    const coordinates = points.map((item, index) => ({
      x: (index / (points.length - 1)) * width,
      y: bottom - ((Number(item.v) - minimum) / span) * (bottom - top),
      t: Number(item.t),
      v: Number(item.v)
    }));
    const line = coordinates.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    return {
      line,
      area: `${line} L${width},${bottom} L0,${bottom} Z`,
      first: coordinates[0], last: coordinates.at(-1), minimum, maximum
    };
  }

  function renderChart(market) {
    const geometry = chartGeometry(market.series);
    $('#chart-skeleton').hidden = true;
    if (!geometry) {
      $('#chart-error').hidden = false;
      return;
    }
    $('#price-chart').removeAttribute('hidden');
    $('#chart-labels').hidden = false;
    $('#chart-path').setAttribute('d', geometry.line);
    $('#chart-area').setAttribute('d', geometry.area);
    const rising = Number(market.market.changePct) > 0;
    $('#chart-path').setAttribute('stroke', rising ? '#ff526b' : '#35a2ff');
    $('#chart-path').setAttribute('stroke-width', '2.3');
    $('#chart-path').setAttribute('fill', 'none');
    $('#chart-area').setAttribute('fill', rising ? 'rgba(255,82,107,.07)' : 'rgba(53,162,255,.08)');
    $('#chart-last-dot').setAttribute('cx', geometry.last.x);
    $('#chart-last-dot').setAttribute('cy', geometry.last.y);
    $('#chart-last-dot').setAttribute('fill', rising ? '#ff526b' : '#35a2ff');
    const chartStage = $('.chart-stage');
    chartStage.classList.toggle('positive', rising);
    const topPercent = Math.max(4, Math.min(90, (geometry.last.y / 260) * 100));
    $('#chart-labels').innerHTML = `
      <span style="top:${topPercent}%">${escapeHTML(formatPrice(geometry.last.v, market.market.currency))}</span>
      <small>${escapeHTML(formatAsOf(geometry.first.t))}</small>
      <small>${escapeHTML(formatAsOf(geometry.last.t))}</small>`;
  }

  function orderbookTick(price, currency) {
    if (currency === 'KRW') {
      if (price >= 500000) return 1000;
      if (price >= 50000) return 100;
      if (price >= 5000) return 10;
      return 1;
    }
    return price >= 10 ? 0.05 : 0.01;
  }

  function renderOrderbook(market) {
    const target = $('#orderbook-table');
    if (!target) return;
    const price = Number(market.market.price);
    if (!Number.isFinite(price)) return;
    const tick = orderbookTick(price, market.market.currency);
    const rows = Array.from({ length: 5 }, (_, index) => {
      const distance = 5 - index;
      const ask = price + tick * distance;
      const bid = price - tick * distance;
      const askQty = 18 + index * 7;
      const bidQty = 22 + (4 - index) * 6;
      return `<div class="order-row"><span class="ask">${escapeHTML(formatPrice(ask, market.market.currency))}</span><span class="quantity">${askQty}주</span><span class="bid">${escapeHTML(formatPrice(bid, market.market.currency))} · ${bidQty}주</span></div>`;
    }).join('');
    target.innerHTML = rows;
    $('#orderbook-mid-price').textContent = formatPrice(price, market.market.currency);
    $('#orderbook-asof').textContent = `${formatAsOf(market.market.asOf)} 공개 가격 기준`;
  }

  function renderHolding(market) {
    const price = Number(market.market.price);
    const sharesInput = $('#holding-shares-input');
    const basisInput = $('#holding-basis-input');
    const shares = Number(sharesInput?.value || state.sellTotal || 100);
    const basis = Number(basisInput?.value || (market.market.currency === 'KRW' ? 70000 : price));
    if (!Number.isFinite(price) || !Number.isFinite(shares) || !Number.isFinite(basis) || basis <= 0) return;
    const value = price * shares;
    const profit = (price - basis) * shares;
    const profitPct = ((price - basis) / basis) * 100;
    if ($('#holding-shares')) $('#holding-shares').textContent = `${shares.toLocaleString('ko-KR')}주`;
    if ($('#holding-basis')) $('#holding-basis').textContent = basis.toLocaleString('ko-KR');
    if ($('#holding-value')) $('#holding-value').textContent = formatPrice(value, market.market.currency);
    if ($('#holding-profit-value')) $('#holding-profit-value').textContent = `${formatPrice(profit, market.market.currency)} · ${formatPercent(profitPct)}`;
    if ($('#holding-return-badge')) $('#holding-return-badge').textContent = profit >= 0 ? '수익 구간' : '손실 구간';
  }

  function renderMarket(market) {
    const info = market.market;
    const derived = market.derived;
    const change = Number(info.changePct);
    $('#current-price').textContent = formatPrice(info.price, info.currency);
    $('#dock-price').textContent = formatPrice(info.price, info.currency);
    $('#price-change').textContent = `${formatPercent(change)} · 전일 대비`;
    $('#price-change').className = `change ${change > 0 ? 'up' : change < 0 ? 'down' : 'neutral'}`;
    $('#price-asof').textContent = `${formatAsOf(info.asOf)} 기준 · ${market.provider}`;
    $('#market-session').textContent = `데모 · ${info.exchange || '시장'} 공개 데이터`;
    $('#data-freshness').textContent = info.freshness === 'RECENT' ? '최근 수신값' : '지연 또는 장 마감';
    $('#data-freshness').classList.toggle('delayed', info.freshness !== 'RECENT');
    $('#info-exchange').textContent = info.exchange || 'UNKNOWN';
    $('#info-currency').textContent = info.currency || 'UNKNOWN';
    $('#market-summary').innerHTML = `
      <div><span>최근 세션 고가</span><b>${escapeHTML(formatPrice(derived.sessionHigh, info.currency))}</b></div>
      <div><span>최근 세션 저가</span><b>${escapeHTML(formatPrice(derived.sessionLow, info.currency))}</b></div>
      <div><span>5일 범위 내 위치</span><b>${Number(derived.rangePositionPct).toFixed(1)}%</b></div>`;
    renderChart(market);
    renderOrderbook(market);
    renderHolding(market);
  }

  function renderMarketError(error) {
    $('#chart-skeleton').hidden = true;
    $('#chart-error').hidden = false;
    $('#chart-error').textContent = `공개 차트를 불러오지 못했어요. ${error.message}`;
    $('#current-price').textContent = '가격 확인 불가';
    $('#price-asof').textContent = '주문 화면에서 최신 가격을 확인해 주세요.';
    $('#data-freshness').textContent = '데이터 없음';
    $('#data-freshness').classList.add('delayed');
  }

  async function loadMarket(force = false) {
    if (state.market && !force) return state.market;
    state.marketError = null;
    try {
      const payload = await fetchJSON(`/api/market?symbol=${encodeURIComponent(state.symbol)}`);
      state.market = payload.data;
      renderMarket(state.market);
      return state.market;
    } catch (error) {
      state.marketError = error;
      renderMarketError(error);
      throw error;
    }
  }

  async function loadNews(force = false) {
    if (state.news && !force) return state.news;
    state.newsError = null;
    try {
      const payload = await fetchJSON(`/api/news?symbol=${encodeURIComponent(state.symbol)}&name=${encodeURIComponent(state.name)}`);
      state.news = payload.data;
      renderNewsPanel(state.news);
      return state.news;
    } catch (error) {
      state.newsError = error;
      state.news = null;
      renderNewsPanel(null, error);
      return null;
    }
  }

  function renderNewsPanel(news, error = null) {
    const target = $('#news-list');
    if (!target) return;
    const items = Array.isArray(news?.items) ? news.items.slice(0, 4) : [];
    if (!items.length) {
      target.innerHTML = `<div class="news-empty"><b>최근 헤드라인을 불러오지 못했어요.</b><span>${escapeHTML(error?.message || '뉴스 영향은 UNKNOWN으로 남겨요.')}</span></div>`;
      return;
    }
    target.innerHTML = items.map((item) => `
      <a class="news-item" href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">
        <h3>${escapeHTML(item.title)}</h3>
        <p>${escapeHTML(item.publisher)} · ${escapeHTML(formatNewsTime(item.publishedAt))} · 원문 보기 ↗</p>
      </a>`).join('');
  }

  async function loadHealth() {
    try {
      const payload = await fetchJSON('/api/health');
      state.health = payload;
      if ($('#coach-mode')) {
        $('#coach-mode').textContent = payload.aiMode
          ? `OpenAI · ${payload.aiModel} 연결`
          : 'AI · 로컬 판단 모드';
      }
    } catch (_) {
      state.health = null;
    }
  }

  async function loadCompanion() {
    if (!state.market) return null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const payload = await fetchJSON('/api/companion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          intent: {
            side: state.side,
            dilemma: state.dilemma,
            asset: state.name,
            symbol: state.symbol,
            total: state.dilemma === 'exit' ? state.portfolio.holdingShares : state.portfolio.availableCash,
            horizon: 'today',
            priority: 'unsure',
            hesitation: state.side === 'sell' ? 'loss' : 'fomo',
            executionChoice: state.planChoice,
            question: ''
          },
          portfolio: state.portfolio,
          market: state.market,
          news: state.news
        })
      });
      state.companion = payload.data;
    } catch (_) {
      state.companion = null;
    } finally {
      clearTimeout(timeout);
    }
    return state.companion;
  }

  function makeVerdict(market, side) {
    const change = Number(market.market.changePct);
    if (side === 'sell') {
      if (change <= -5) return {
        badge: '30초 판단 · 이유부터 확인',
        title: '많이 떨어졌지만, 이것만으로 전부 팔아야 한다는 결론은 만들 수 없어요.',
        action: '내가 산 이유가 깨졌는지, 미리 정한 손실선에 닿았는지 먼저 확인해요.'
      };
      if (change < 0) return {
        badge: '30초 판단 · 잠깐만',
        title: '오늘 내렸다는 것만으로 지금 팔 때라고 말할 수는 없어요.',
        action: '가격이 무서운 건지, 내 투자 이유가 바뀐 건지 먼저 나눠 봐요.'
      };
      return {
        badge: '30초 판단 · 내 기준 확인',
        title: '오늘 가격만 보고 지금 팔 때라고 정하기는 어려워요.',
        action: '내 목표 가격과 투자 이유가 달라졌는지 먼저 확인해요.'
      };
    }
    if (change >= 5) return {
      badge: '30초 판단 · 조급함 확인',
      title: '많이 올랐지만, 이것만으로 지금 사야 한다는 결론은 만들 수 없어요.',
      action: '놓칠까 봐 급한 건지, 원래 세운 매수 이유가 있는지 먼저 나눠 봐요.'
    };
    if (change > 0) return {
      badge: '30초 판단 · 총액 확인',
      title: '오늘 올랐다는 것만으로 지금 사야 한다는 뜻은 아니에요.',
      action: '써도 되는 총액과 다시 볼 가격을 먼저 정해요.'
    }
    return {
      badge: '30초 판단 · 이유 확인',
      title: '싸 보인다는 이유만으로 지금 사기 좋은 때라고 말할 수는 없어요.',
      action: '왜 떨어졌는지와 얼마나 오래 들고 갈지 먼저 확인해요.'
    };
  }

  function reasonChoices(side) {
    if (side === 'sell') {
      return [
        ['fear', '더 떨어질까 무서워요'],
        ['community', '토론방을 보니 불안해요'],
        ['rule', '언제 팔지 기준이 없어요']
      ];
    }
    return [
      ['fomo', '더 오를까 조급해요'],
      ['community', '토론방에서 산다고 해요'],
      ['rule', '언제 살지 기준이 없어요']
    ];
  }

  function reasonResponse(side, reason) {
    const responses = side === 'sell' ? {
      fear: ['불안과 매도 근거를 나눠 볼 때예요.', '새 악재가 확인됐는지, 미리 정한 손실선에 닿았는지 두 가지만 확인해요. 둘 다 아니라면 잠깐 멈추고 다시 볼 시간을 정할 수 있어요.'],
      community: ['토론방의 결론은 내 기준이 아니에요.', '글마다 산 가격과 기다릴 수 있는 시간이 달라요. 내 매수가와 내가 산 이유를 먼저 적고 비교해요.'],
      rule: ['지금 필요한 건 예측보다 내 기준이에요.', '“투자 이유가 깨지면 다시 본다” 또는 “손실선에 닿으면 다시 본다” 중 하나만 먼저 정해요.']
    } : {
      fomo: ['조급함과 매수 근거를 나눠 볼 때예요.', '오늘 놓쳐도 되는 금액인지, 원래 생각한 가격인지 확인해요. 둘 다 아니라면 총액부터 정해요.'],
      community: ['토론방의 확신은 내 계획이 아니에요.', '글마다 산 가격과 목표가 달라요. 내가 감당할 총액과 보유 기간을 먼저 정해요.'],
      rule: ['지금 필요한 건 예측보다 내 기준이에요.', '“이 가격 아래에서만 본다” 또는 “총액을 넘기지 않는다” 중 하나만 먼저 정해요.']
    };
    return responses[reason] || responses.rule;
  }

  function signalItems(market) {
    const info = market.market;
    const derived = market.derived;
    const changeText = Number(info.changePct) < 0 ? '내렸어요' : Number(info.changePct) > 0 ? '올랐어요' : '변화가 거의 없어요';
    const range = Number(derived.rangePositionPct);
    const rangeText = range < 33 ? '아래쪽' : range > 67 ? '위쪽' : '가운데 부근';
    return [
      ['1', '오늘 가격 움직임', `전일 대비 ${formatPercent(info.changePct)}, 현재 공개값은 ${changeText}`],
      ['2', '최근 가격대에서의 위치', `최근 5일 공개 범위의 ${rangeText}(${range.toFixed(1)}%)에 있어요.`],
      ['3', '데이터 기준 시각', `${formatAsOf(info.asOf)} 기준 · ${info.freshness === 'RECENT' ? '최근 수신값' : '지연 또는 장 마감 값'}`]
    ];
  }

  function formatPlanTotal(value, side) {
    const number = Number(value);
    if (side === 'sell') return `${number.toLocaleString('ko-KR')}주`;
    if (number >= 10000 && number % 10000 === 0) return `${(number / 10000).toLocaleString('ko-KR')}만 원`;
    return `${number.toLocaleString('ko-KR')}원`;
  }

  function buildCurrentPlan() {
    if (!planEngine) return null;
    const total = state.side === 'buy' ? state.buyTotal : state.sellTotal;
    return planEngine.analyzeInput({
      side: state.side,
      asset: state.name,
      symbol: state.symbol,
      total,
      horizon: 'today',
      priority: 'unsure',
      question: ''
    });
  }

  function executionChoiceMarkup(plan) {
    if (!plan || plan.status !== 'ready') return '';
    const once = plan.scenarios.find((item) => item.id === 'once');
    const split = plan.scenarios.find((item) => item.id === 'split3');
    const totalLabel = formatPlanTotal(plan.input.total, state.side);
    const action = state.side === 'buy' ? '살까요?' : '팔까요?';
    return `
      <section class="execution-choice" aria-labelledby="execution-title">
        <div class="execution-heading"><span>2단계 · 실행 방식</span><h2 id="execution-title">${escapeHTML(totalLabel)}, 어떻게 ${action}</h2><p>결정이 막막하면 ‘나눠서’부터 보세요. 선택하면 AI가 공개 시세와 뉴스로 지금 판단을 다시 검토해요.</p></div>
        <div class="execution-options">
          <button type="button" data-plan-choice="once"><span>한 번에</span><b>${escapeHTML(once.chunkLabels[0])}</b><small>확인 1번 · 오늘 끝내기</small></button>
          <button type="button" data-plan-choice="split3" class="guided"><em>초보자 기본안</em><span>나눠서</span><b>${state.side === 'buy' ? '약 333만 원씩 3번' : `약 ${Math.floor(plan.input.total / 3)}주씩 3번`}</b><small>중간 확인 2번 · 멈출 수 있음</small></button>
        </div>
        <div id="plan-result" class="plan-result" hidden></div>
      </section>`;
  }

  function setCoachProgress(step) {
    $$('[data-progress]').forEach((item) => {
      const itemStep = Number(item.dataset.progress);
      item.classList.toggle('active', itemStep === step);
      item.classList.toggle('done', itemStep < step);
    });
  }

  function dilemmaCopy() {
    return {
      entry: ['매수 타이밍', '언제, 얼마나 들어갈지 판단할게요.'],
      exit: ['매도 타이밍', '지금 줄일지, 더 볼지 판단할게요.'],
      all: ['매수·매도 기준', '지금 무엇부터 해야 할지 판단할게요.']
    }[state.dilemma] || ['타이밍', '현재 상황을 판단할게요.'];
  }

  function renderPortfolioStep(errorMessage = '') {
    const copy = dilemmaCopy();
    const p = state.portfolio;
    const hiddenFields = [];
    const visibleFields = [];
    const fields = {
      shares: `<label><span>보유 수량</span><div><input id="portfolio-shares" type="number" min="0" step="1" value="${escapeHTML(p.holdingShares)}"><i>주</i></div></label>`,
      average: `<label><span>평균 매수가</span><div><input id="portfolio-average" type="number" min="0" step="100" value="${escapeHTML(p.averagePrice)}"><i>원</i></div></label>`,
      weight: `<label><span>이 종목 비중</span><div><input id="portfolio-weight" type="number" min="0" max="100" step="1" value="${escapeHTML(p.stockWeightPct)}"><i>%</i></div></label>`,
      cash: `<label><span>추가 가능 금액</span><div><input id="portfolio-cash" type="number" min="0" step="10000" value="${escapeHTML(p.availableCash)}"><i>원</i></div></label>`
    };
    const visibleKeys = state.dilemma === 'entry' ? ['weight', 'cash'] : state.dilemma === 'exit' ? ['shares', 'average', 'weight'] : ['shares', 'average', 'weight', 'cash'];
    ['shares', 'average', 'weight', 'cash'].forEach((key) => {
      if (visibleKeys.includes(key)) visibleFields.push(fields[key]);
      else {
        const hidden = { shares: ['portfolio-shares', p.holdingShares], average: ['portfolio-average', p.averagePrice], weight: ['portfolio-weight', p.stockWeightPct], cash: ['portfolio-cash', p.availableCash] }[key];
        hiddenFields.push(`<input id="${hidden[0]}" type="hidden" value="${escapeHTML(hidden[1])}">`);
      }
    });
    if ($('#intent-picker')) $('#intent-picker').hidden = true;
    setCoachProgress(2);
    if ($('#coach-mode')) $('#coach-mode').textContent = `AI · ${copy[0]} 기준 확인`;
    $('#coach-content').setAttribute('aria-busy', 'false');
    $('#coach-content').innerHTML = `<div class="portfolio-step stage-screen">
      <span class="selected-dilemma">${escapeHTML(copy[0])}</span>
      <h2>내 계좌 기준만<br>빠르게 확인할게요.</h2>
      <p>수정 가능한 데모 값이에요. 판단에 필요한 항목만 보여드려요.</p>
      <div class="portfolio-form portfolio-compact">${visibleFields.join('')}</div>
      ${hiddenFields.join('')}
      ${errorMessage ? `<p class="portfolio-error">${escapeHTML(errorMessage)}</p>` : ''}
      <button class="report-cta" type="button" data-action="analyze-portfolio">내 기준으로 지금 판단 <span>→</span></button>
      <small class="stage-disclaimer">실서비스에서는 동의 후 계좌 정보가 자동으로 채워집니다.</small>
    </div>`;
  }

  function readPortfolioForm() {
    const next = {
      holdingShares: Number($('#portfolio-shares')?.value),
      averagePrice: Number($('#portfolio-average')?.value),
      stockWeightPct: Number($('#portfolio-weight')?.value),
      availableCash: Number($('#portfolio-cash')?.value),
      riskStyle: 'balanced',
      horizon: 'one_year'
    };
    if (!Object.values(next).slice(0, 4).every(Number.isFinite) || next.holdingShares < 0 || next.averagePrice < 0 || next.stockWeightPct < 0 || next.stockWeightPct > 100 || next.availableCash < 0) {
      renderPortfolioStep('수량·가격·비중·금액을 다시 확인해주세요.');
      return false;
    }
    state.portfolio = next;
    state.sellTotal = Math.max(1, Math.round(next.holdingShares));
    state.buyTotal = Math.max(1, Math.round(next.availableCash));
    return true;
  }

  function localTimingFallback() {
    const p = state.portfolio;
    const day = Number(state.market?.market?.changePct || 0);
    if (state.dilemma === 'entry') {
      if (p.stockWeightPct >= 25) return ['WAIT_CHECK', 'ENTER_WAIT', '지금은 추가 매수보다 종목 비중을 낮추는 게 먼저예요.'];
      if (Math.abs(day) >= 5) return ['WAIT_CHECK', 'ENTER_WAIT', '오늘은 변동이 커서 신규 매수 보류가 기본안이에요.'];
      return ['BUY_CHECK', 'ENTER_SPLIT', '진입한다면 한 번보다 3번 분할이 기본안이에요.'];
    }
    if (state.dilemma === 'exit') {
      if (p.stockWeightPct >= 25) return ['SELL_CHECK', 'EXIT_PARTIAL', '전량 매도보다 25% 일부 정리를 먼저 검토할 구간이에요.'];
      return ['WAIT_CHECK', 'EXIT_WAIT', '가격 급변만으로 팔기보다 보유 이유 확인이 먼저예요.'];
    }
    if (p.stockWeightPct >= 25) return ['SELL_CHECK', 'BOTH_REBALANCE', '지금은 신규 매수보다 기존 비중 정리가 먼저예요.'];
    return ['WAIT_CHECK', 'BOTH_WAIT', '매수·매도보다 내 기준을 먼저 세울 구간이에요.'];
  }

  function renderAnalysisProgress() {
    const p = state.portfolio;
    const current = Number(state.market?.market?.price);
    const returnPct = p.averagePrice > 0 && Number.isFinite(current) ? ((current - p.averagePrice) / p.averagePrice) * 100 : null;
    const dayChange = Number(state.market?.market?.changePct);
    const newsCount = state.news?.items?.length;
    if ($('#coach-mode')) $('#coach-mode').textContent = 'AI · 3가지 근거 대조 중';
    $('#coach-content').setAttribute('aria-busy', 'true');
    $('#coach-content').innerHTML = `<div class="analysis-stage" role="status" aria-label="종목 분석 진행 중">
      <div class="analysis-stage-head"><span>AI 분석 중</span><b>${escapeHTML(state.name)} · 지금</b></div>
      <h2>내 계좌와 오늘 시장을<br>대조하고 있어요.</h2>
      <p>결론 전에 필요한 3가지만 확인합니다.</p>
      <div class="analysis-meter" aria-hidden="true"><i></i></div>
      <ol class="analysis-checks">
        <li data-analysis-row="portfolio"><i>✓</i><div><b>내 계좌</b><span>비중 ${p.stockWeightPct.toFixed(1)}%${returnPct === null ? '' : ` · 손익 ${formatPercent(returnPct)}`}</span></div><em>확인</em></li>
        <li data-analysis-row="market"><i>2</i><div><b>오늘 가격</b><span>${Number.isFinite(dayChange) ? `${formatPercent(dayChange)} · 5일 위치 계산` : '공개 시세 확인 중'}</span></div><em>대조 중</em></li>
        <li data-analysis-row="news"><i>3</i><div><b>최근 기사</b><span>${Number.isFinite(newsCount) ? `관련 기사 ${newsCount}건 선별` : '관련 기사 선별 중'}</span></div><em>대기</em></li>
      </ol>
      <div class="analysis-ai-line"><span></span><b>AI가 근거를 한 문장씩 정리 중</b></div>
    </div>`;
    setTimeout(() => {
      const row = $('[data-analysis-row="market"]');
      if (!row) return;
      row.classList.add('done'); row.querySelector('i').textContent = '✓'; row.querySelector('em').textContent = '확인';
    }, 550);
    setTimeout(() => {
      const row = $('[data-analysis-row="news"]');
      if (!row) return;
      row.classList.add('done'); row.querySelector('i').textContent = '✓'; row.querySelector('em').textContent = '확인';
    }, 1150);
  }

  async function createTimingReport() {
    if (!readPortfolioForm()) return;
    setCoachProgress(3);
    const analysisStartedAt = Date.now();
    renderAnalysisProgress();
    try {
      await Promise.all([loadMarket(false), loadNews(false), loadHealth()]);
      const minimumVisible = new Promise((resolve) => setTimeout(resolve, Math.max(0, 1800 - (Date.now() - analysisStartedAt))));
      await Promise.all([loadCompanion(), minimumVisible]);
      renderTimingReport(false);
    } catch (error) {
      renderCoachError(error);
    }
  }

  function renderTimingReport(aiPending = false) {
    const market = state.market;
    if (!market) return;
    const p = state.portfolio;
    const c = state.companion || {};
    const fallback = localTimingFallback();
    const stance = c.stance || fallback[0];
    const timing = c.timing || fallback[1];
    const timingLabel = c.timingLabel || fallback[2];
    const current = Number(market.market.price);
    const returnPct = p.averagePrice > 0 ? ((current - p.averagePrice) / p.averagePrice) * 100 : 0;
    const dayChange = Number(market.market.changePct || 0);
    const range = Number(market.derived.rangePositionPct || 0);
    const stanceMeta = {
      SELL_CHECK: ['매도 우선 검토', 'sell'], WAIT_CHECK: ['관망·조건 확인', 'wait'],
      BUY_CHECK: ['매수 우선 검토', 'buy'], INSUFFICIENT: ['정보 부족', 'unknown']
    }[stance] || ['조건 확인', 'wait'];
    const newsItems = (state.news?.items || []).slice(0, 3);
    const topNews = newsItems[0];
    const portfolioText = c.portfolioDiagnosis || `현재 ${p.holdingShares.toLocaleString('ko-KR')}주, 평균 ${p.averagePrice.toLocaleString('ko-KR')}원, 종목 비중 ${p.stockWeightPct}%예요.`;
    const marketText = c.marketDiagnosis || `오늘 ${formatPercent(dayChange)}, 최근 5일 가격대의 ${range.toFixed(1)}% 위치예요.`;
    const newsText = c.newsDiagnosis || (topNews ? `최근 기사 ${newsItems.length}건을 확인했어요. 제목만으로 가격 원인을 단정하지 않아요.` : '관련 최신 기사를 찾지 못했어요.');
    const decisionType = c.decisionType || ({ entry: '매수 판단', exit: '매도 판단', all: '우선순위 판단' }[state.dilemma]);
    const actionLabel = c.actionLabel || ({ entry: '오늘 추가 매수', exit: '먼저 검토할 수량', all: '오늘의 우선순위' }[state.dilemma]);
    const actionValue = c.actionValue || (state.dilemma === 'entry' ? '0원 · 보류' : state.dilemma === 'exit' ? `${Math.max(1, Math.round(p.holdingShares * .25))}주 · 25%` : '기준 먼저 설정');
    const nextCheck = c.nextCheck || '계좌 비중과 새 기사를 확인한 뒤 다시 판단';
    const modelPlan = Array.isArray(c.actionPlan) && c.actionPlan.length === 3 ? c.actionPlan : [];
    const plan = modelPlan.length ? modelPlan : state.dilemma === 'entry'
      ? [`오늘 추가 가능 금액 ${p.availableCash.toLocaleString('ko-KR')}원을 넘기지 않기`, '진입한다면 총액을 3번으로 나누기', nextCheck]
      : state.dilemma === 'exit'
        ? ['보유 이유를 깨는 새 소식 확인', `필요하면 ${Math.max(1, Math.round(p.holdingShares * .25))}주부터 검토`, nextCheck]
        : ['오늘 추가 매수는 멈추기', `보유분 중 ${Math.max(1, Math.round(p.holdingShares * .25))}주 정리 여부 점검`, nextCheck];
    const primaryButton = state.dilemma === 'entry' ? '오늘 매수 보류로 메모' : state.dilemma === 'exit' ? '정리 수량 검토안 저장' : '오늘 우선순위 저장';
    state.report = { stance, timing, timingLabel };
    setCoachProgress(3);
    if ($('#coach-mode')) $('#coach-mode').textContent = aiPending ? 'AI · 결론 먼저 표시' : c.mode === 'ai' ? `OpenAI · ${c.model || '실시간 분석'}` : 'AI · 공개 데이터 분석';
    $('#coach-content').setAttribute('aria-busy', 'false');
    $('#coach-content').innerHTML = `<div class="timing-report decision-report ${escapeHTML(state.dilemma)}">
      <div class="decision-report-head"><div><span>${escapeHTML(decisionType)}</span><small>${aiPending ? 'AI 근거 보강 중' : `계좌·가격·기사 ${newsItems.length}건 분석`}</small></div><h2>${escapeHTML(timingLabel)}</h2></div>
      <section class="today-action ${escapeHTML(stanceMeta[1])}" aria-label="오늘 할 일"><span>${escapeHTML(actionLabel)}</span><strong>${escapeHTML(actionValue)}</strong><p><b>다시 볼 조건</b> ${escapeHTML(nextCheck)}</p></section>
      <section class="compact-proof" aria-labelledby="proof-title"><h3 id="proof-title">왜 이렇게 봤냐면</h3>
        <div><b>내 계좌</b><strong>${p.stockWeightPct.toFixed(1)}%</strong><span>${escapeHTML(portfolioText)}</span></div>
        <div><b>오늘 가격</b><strong class="${dayChange >= 0 ? 'up' : 'down'}">${escapeHTML(formatPercent(dayChange))}</strong><span>${escapeHTML(marketText)}</span></div>
        ${topNews ? `<a href="${escapeHTML(topNews.url)}" target="_blank" rel="noopener noreferrer"><b>최근 기사</b><strong>${escapeHTML(topNews.publisher)}</strong><span>${escapeHTML(topNews.title)}</span><i>↗</i></a>` : `<div><b>최근 기사</b><strong>UNKNOWN</strong><span>${escapeHTML(newsText)}</span></div>`}
      </section>
      <details class="compact-detail"><summary>분석 기준 더 보기 <span>+</span></summary><ol>${plan.map((item, index) => `<li><b>${index + 1}</b><span>${escapeHTML(item)}</span></li>`).join('')}</ol><p>${escapeHTML(c.riskNote || '공개 시세와 기사 제목은 지연되거나 실제 주문 시점과 다를 수 있어요.')}</p><div><a href="${escapeHTML(market.sourceUrl)}" target="_blank" rel="noopener noreferrer">시세 원문 ↗</a>${state.news?.sourceUrl ? `<a href="${escapeHTML(state.news.sourceUrl)}" target="_blank" rel="noopener noreferrer">기사 검색 원문 ↗</a>` : ''}</div></details>
      <div class="report-actions"><button class="primary" type="button" data-decision="pause">${escapeHTML(primaryButton)}</button><button type="button" data-action="restart-flow">다른 고민 선택</button></div>
      <p id="decision-confirmation" class="report-boundary">실제 주문은 실행하지 않아요 · ${escapeHTML(formatAsOf(market.market.asOf))} 기준</p>
    </div>`;
  }

  function renderActionPlan() {
    const c = state.companion || {};
    const concentrated = state.portfolio.stockWeightPct >= 25;
    const concentratedPlan = ['현재 종목 비중이 25%를 넘으므로 오늘 추가 매수는 보류해요.', `비중을 줄인다면 보유 ${state.portfolio.holdingShares.toLocaleString('ko-KR')}주 중 약 ${Math.max(1, Math.round(state.portfolio.holdingShares * .25))}주부터 검토해요.`, '종목 비중이 25% 아래로 내려오고 새 공시를 확인한 뒤 다시 판단해요.'];
    const modelPlan = Array.isArray(c.actionPlan) && c.actionPlan.length === 3 ? c.actionPlan : (Array.isArray(c.steps) ? c.steps : []);
    const fallbackPlan = concentrated ? concentratedPlan : state.dilemma === 'entry'
      ? [`추가 가능 금액 ${state.portfolio.availableCash.toLocaleString('ko-KR')}원을 넘기지 않아요.`, '진입한다면 총액을 3번으로 나눠 첫 주문 뒤 다시 확인해요.', '주문 직전 최신 호가와 새 공시를 확인해요.']
      : state.dilemma === 'exit'
        ? ['보유 이유를 깨뜨린 새 소식이 있는지 확인해요.', `정리가 필요하면 ${Math.max(1, Math.round(state.portfolio.holdingShares * .25))}주부터 검토해요.`, '전량 판단 전 종목 비중과 최신 호가를 다시 확인해요.']
        : ['감당 가능한 최대 종목 비중을 먼저 정해요.', '추가 매수 금액과 일부 정리 수량을 따로 적어요.', '둘 중 하나만 오늘 실행하고 나머지는 보류해요.'];
    const steps = concentrated ? concentratedPlan : (modelPlan.length === 3 ? modelPlan : fallbackPlan);
    setCoachProgress(4);
    $('#coach-content').innerHTML = `<div class="action-plan-screen stage-screen">
      <span class="stage-kicker">4단계 · 오늘의 실행안</span>
      <h2>${escapeHTML(state.report?.timingLabel || localTimingFallback()[2])}</h2>
      <p>AI가 근거를 바탕으로 정리한 기본안이에요. 실제 주문은 아직 실행되지 않습니다.</p>
      <ol class="action-plan-list">${steps.map((step, index) => `<li><b>${index + 1}</b><div><span>${index === 0 ? '지금' : index === 1 ? '주문 전' : '다시 볼 때'}</span><p>${escapeHTML(step)}</p></div></li>`).join('')}</ol>
      <div class="action-risk"><b>판단을 다시 열어야 하는 신호</b><p>${escapeHTML((c.watchFor || ['새 공시·실적', '종목 비중 변화', '가격 급변']).join(' · '))}</p></div>
      <button class="report-cta" type="button" data-action="restart-flow">다른 고민으로 다시 분석하기 <span>↻</span></button>
      <small class="stage-disclaimer">AI 리포트는 참고 자료이며 수익이나 체결을 보장하지 않습니다.</small>
    </div>`;
  }

  function renderPlanResult(choice) {
    const plan = buildCurrentPlan();
    const output = $('#plan-result');
    if (!output || !plan || plan.status !== 'ready') return;
    const rehearsal = planEngine.buildRehearsal(plan, choice);
    const scenario = plan.scenarios.find((item) => item.id === choice);
    $$('[data-plan-choice]').forEach((button) => button.classList.toggle('selected', button.dataset.planChoice === choice));
    output.hidden = false;
    output.innerHTML = `
      <span>${choice === 'once' ? '한 번에 선택했어요' : '세 번 나누기를 선택했어요'}</span>
      <h3>${escapeHTML(scenario.chunkLabels.join(' → '))}</h3>
      <ol>${rehearsal.steps.map((step) => `<li>${escapeHTML(step)}</li>`).join('')}</ol>
      <p><b>멈춤</b> 종목·총량·이유가 바뀌거나 이해 안 되는 주문 항목이 있으면 남은 주문은 보류해요.</p>`;
  }

  function stageReasonMarkup() {
    const action = state.side === 'buy' ? '사고' : '팔고';
    const reasons = reasonChoices(state.side).map(([value, label]) =>
      `<button type="button" data-coach-reason="${value}"><b>${escapeHTML(label)}</b><span>이유로 기록하기 <i>→</i></span></button>`).join('');
    return `<div class="stage-screen reason-screen">
      <span class="stage-kicker">2단계 · 이유</span>
      <h2>왜 ${action} 싶으세요?</h2>
      <p>가장 가까운 이유 하나만 골라주세요. 정답은 없어요.</p>
      <div class="stage-choice-list">${reasons}</div>
    </div>`;
  }

  function evidenceFocusMarkup() {
    return ['price', 'news', 'basis'].map((value) => {
      const labels = {
        price: ['가격 변화', '오늘 얼마나 움직였는지 먼저 볼게요.'],
        news: ['새로운 뉴스', '실적·공시·이슈가 있는지 먼저 볼게요.'],
        basis: ['내 기준', state.side === 'buy' ? '얼마에, 얼마를 쓸지 먼저 볼게요.' : '내 매수가와 손익 기준을 먼저 볼게요.']
      }[value];
      return `<button type="button" class="${state.evidenceFocus === value ? 'selected' : ''}" data-evidence-focus="${value}"><b>${labels[0]}</b><span>${labels[1]}</span></button>`;
    }).join('');
  }

  function renderEvidenceStep() {
    const market = state.market;
    if (!market) {
      $('#coach-content').innerHTML = '<div class="stage-loading"><span></span><p>현재 가격과 뉴스를 가져오고 있어요.</p></div>';
      return;
    }
    const info = market.market;
    const derived = market.derived;
    const newsItems = (state.news?.items || []).slice(0, 2);
    const newsMarkup = newsItems.length
      ? newsItems.map((item) => `<a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer"><b>${escapeHTML(item.title)}</b><span>${escapeHTML(item.publisher)}</span></a>`).join('')
      : '<p class="stage-muted">관련 공개 뉴스가 없어 영향은 아직 모르겠어요.</p>';
    setCoachProgress(3);
    if ($('#coach-mode')) $('#coach-mode').textContent = 'AI · 근거를 같이 확인해요';
    $('#coach-content').setAttribute('aria-busy', 'false');
    $('#coach-content').innerHTML = `<div class="stage-screen evidence-screen">
      <span class="stage-kicker">3단계 · 근거</span>
      <h2>무엇을 먼저 확인할까요?</h2>
      <p>지금 제일 중요한 근거 하나를 고르면, 관련 정보만 짧게 정리해드릴게요.</p>
      <div class="evidence-focus-list">${evidenceFocusMarkup()}</div>
      <div class="evidence-snapshot">
        <div class="snapshot-row"><span>현재 공개 가격</span><b>${escapeHTML(formatPrice(info.price, info.currency))} <em>${escapeHTML(formatPercent(info.changePct))}</em></b></div>
        <div class="snapshot-row"><span>최근 5일 범위 위치</span><b>${Number(derived.rangePositionPct).toFixed(1)}%</b></div>
        <div class="snapshot-news"><span>최근 헤드라인</span><div>${newsMarkup}</div></div>
      </div>
      <button class="stage-next" type="button" data-action="evidence-next" ${state.evidenceFocus ? '' : 'disabled'}>이 근거를 확인했어요 <span>→</span></button>
      <p class="stage-source">${escapeHTML(market.provider)} · ${escapeHTML(formatAsOf(info.asOf))} 기준</p>
    </div>`;
  }

  function renderDecisionStep() {
    const market = state.market;
    const companion = state.companion || {};
    if (!market) return;
    const verdict = makeVerdict(market, state.side);
    const stanceMeta = {
      SELL_CHECK: ['매도 쪽을 먼저 검토', 'sell'],
      WAIT_CHECK: ['조건 확인이 먼저', 'wait'],
      BUY_CHECK: ['매수 쪽을 먼저 검토', 'buy'],
      INSUFFICIENT: ['정보가 더 필요해요', 'unknown']
    }[companion.stance] || ['조건 확인이 먼저', 'wait'];
    const title = companion.mode === 'ai' ? companion.opening : verdict.title;
    const body = companion.observation || verdict.action;
    const choiceLabels = state.side === 'buy'
      ? [['once', '한 번에 보기', '결정하고 오늘 끝내기'], ['split', '나눠서 보기', '중간에 다시 확인하기'], ['wait', '오늘은 기다리기', '조건을 정하고 다시 보기']]
      : [['all', '전부 팔기 검토', '이유가 분명할 때'], ['part', '일부만 줄이기', '불안을 줄이며 다시 보기'], ['wait', '조금 더 보기', '확인할 조건을 정하기']];
    const choices = choiceLabels.map(([value, label, note]) => `<button type="button" class="${state.decisionChoice === value ? 'selected' : ''}" data-decision-choice="${value}"><b>${label}</b><span>${note}</span></button>`).join('');
    const newsItems = (state.news?.items || []).slice(0, 2);
    setCoachProgress(4);
    if ($('#coach-mode')) $('#coach-mode').textContent = companion.mode === 'ai' ? `OpenAI · ${companion.model || '실시간 분석'}` : '카카오 AI · 공개 데이터 기반';
    $('#coach-content').setAttribute('aria-busy', 'false');
    $('#coach-content').innerHTML = `<div class="stage-screen decision-screen">
      <span class="stage-kicker">4단계 · 내 결정</span>
      <h2>이제 선택지만 정리해볼게요.</h2>
      <article class="compact-verdict"><div><span class="stance ${stanceMeta[1]}">${stanceMeta[0]}</span><small>${companion.confidence || 'LOW'} · ${escapeHTML(state.evidenceFocus || '공개 근거')}</small></div><h3>${escapeHTML(title)}</h3><p>${escapeHTML(body)}</p></article>
      <p class="decision-question">어떤 방식이 지금의 나에게 가장 편한가요?</p>
      <div class="decision-choice-list">${choices}</div>
      <div id="decision-response" class="decision-response" hidden></div>
      <div class="decision-evidence"><b>판단에 사용한 근거</b><span>${escapeHTML(formatPercent(market.market.changePct))} · 최근 5일 ${Number(market.derived.rangePositionPct).toFixed(1)}% 위치 · 뉴스 ${newsItems.length}건</span></div>
      <button class="restart-flow" type="button" data-action="restart-flow">처음 질문부터 다시 보기</button>
    </div>`;
  }

  async function loadCoachData(force = false) {
    await Promise.all([loadMarket(force), loadNews(force), loadHealth()]);
    await loadCompanion();
  }

  async function chooseReason(reason) {
    state.reason = reason;
    state.evidenceFocus = null;
    state.decisionChoice = null;
    setCoachProgress(3);
    $('#coach-content').setAttribute('aria-busy', 'true');
    $('#coach-content').innerHTML = '<div class="stage-loading"><span></span><p>현재 가격과 뉴스를 확인해서<br>다음 질문을 준비하고 있어요.</p></div>';
    try {
      await loadCoachData(false);
      renderEvidenceStep();
    } catch (error) {
      renderCoachError(error);
    }
  }

  async function chooseEvidence(focus) {
    state.evidenceFocus = focus;
    state.decisionChoice = null;
    renderEvidenceStep();
  }

  async function applyPlanChoice(choice) {
    if (choice !== 'once' && choice !== 'split3') return;
    state.planChoice = choice;
    renderPlanResult(choice);
    setCoachProgress(3);
    const analysis = $('#analysis-after-plan');
    if (analysis) {
      analysis.hidden = false;
      analysis.innerHTML = '<div class="analysis-loading"><span></span><p>이제 공개 가격과 최신 뉴스를 읽고<br>왜 지금 이 방식이 맞는지 쉽게 정리할게요.</p></div>';
      analysis.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    await refreshCoach(false, choice);
  }

  function renderExecutionStep() {
    const plan = buildCurrentPlan();
    const sideQuestion = state.side === 'sell' ? '얼마나 팔지 정해볼까요?' : '얼마나 살지 정해볼까요?';
    if ($('#intent-picker')) $('#intent-picker').hidden = true;
    if ($('#coach-mode')) $('#coach-mode').textContent = 'AI · 주문 방식을 먼저 정리해요';
    setCoachProgress(2);
    $('#coach-content').setAttribute('aria-busy', 'false');
    $('#coach-content').innerHTML = `
      <p class="coach-question">${escapeHTML(state.name)} · ${escapeHTML(sideQuestion)}</p>
      ${executionChoiceMarkup(plan)}
      <div id="analysis-after-plan" class="analysis-after-plan" hidden></div>`;
  }

  function renderCoachReady(selectedChoice = state.planChoice) {
    const market = state.market;
    const verdict = makeVerdict(market, state.side);
    const companion = state.companion || {};
    const signals = signalItems(market).map(([number, title, body]) => `
      <div class="signal-item"><i>${number}</i><b>${escapeHTML(title)}</b><span>${escapeHTML(body)}</span></div>`).join('');
    const sideQuestion = state.side === 'sell' ? '지금 팔아야 할까?' : '지금 사도 될까?';
    const personalLabel = state.side === 'sell' ? '내 매수가' : '내가 생각한 가격';
    const personalPlaceholder = state.market.market.currency === 'KRW' ? '예: 220000' : '예: 42.50';
    const isLiveAI = companion.mode === 'ai';
    const stanceMeta = {
      SELL_CHECK: ['매도 검토 신호', 'sell'],
      WAIT_CHECK: ['관망·조건 확인', 'wait'],
      BUY_CHECK: ['매수 검토 신호', 'buy'],
      INSUFFICIENT: ['정보 부족', 'unknown']
    }[companion.stance] || ['조건 확인 우선', 'wait'];
    const headline = isLiveAI ? companion.opening : verdict.title;
    const companionText = companion.observation || '공개 가격의 위치는 확인했지만, 가격만으로 다음 방향을 예측할 수는 없어요.';
    const whyNow = Array.isArray(companion.whyNow) && companion.whyNow.length ? companion.whyNow : [verdict.action, companionText];
    const steps = Array.isArray(companion.steps) && companion.steps.length === 3
      ? companion.steps
      : ['최신 뉴스 원문을 확인해요.', '내 매수가와 투자 이유를 확인해요.', '주문 화면의 최신 호가를 다시 확인해요.'];
    const watchFor = Array.isArray(companion.watchFor) ? companion.watchFor : ['새 공시·실적', '내 기준 변화'];
    const decisionLabel = state.side === 'sell' ? '내 이유 확인하고 다시 판단할게요' : '내 총액 확인하고 다시 판단할게요';
    const reasons = reasonChoices(state.side).map(([value, label]) =>
      `<button type="button" data-coach-reason="${value}">${escapeHTML(label)}<span>→</span></button>`).join('');
    const newsItems = (state.news?.items || []).slice(0, 4);
    const plan = buildCurrentPlan();
    const newsCards = newsItems.length
      ? newsItems.map((item, index) => `<a class="news-card" href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">
          <i>${index + 1}</i><div><b>${escapeHTML(item.title)}</b><span>${escapeHTML(item.publisher)} · ${escapeHTML(formatNewsTime(item.publishedAt))}</span></div><em>↗</em>
        </a>`).join('')
      : `<p class="news-empty">${escapeHTML(state.newsError?.message || '연결된 최신 뉴스가 없어 영향은 UNKNOWN으로 남겼어요.')}</p>`;
    if ($('#coach-mode')) $('#coach-mode').textContent = isLiveAI
      ? `OpenAI · ${escapeHTML(companion.model || state.health?.aiModel || 'Responses API')} 실시간 분석`
      : 'AI · 규칙 기반 대체 모드';
    $('#coach-content').innerHTML = `
      <p class="coach-question">${escapeHTML(state.name)} · ${escapeHTML(sideQuestion)}</p>
      ${executionChoiceMarkup(plan)}
      <div id="analysis-after-plan" class="analysis-after-plan"${selectedChoice ? '' : ' hidden'}>
      <article class="verdict-card">
        <div class="verdict-meta"><span class="stance ${escapeHTML(stanceMeta[1])}">${escapeHTML(stanceMeta[0])}</span><small>${isLiveAI ? 'OPENAI LIVE' : 'SAFE FALLBACK'} · 확신 ${escapeHTML(companion.confidence || 'LOW')}</small></div>
        <h2>${escapeHTML(headline)}</h2>
        <p>${escapeHTML(companionText)}</p>
      </article>
      <div class="plain-flow" aria-label="지금 판단 요약">
        <div><b>지금</b><span>${escapeHTML(verdict.action)}</span></div>
        <div><b>왜?</b><span>${escapeHTML(whyNow[0])}</span></div>
        <div><b>다시 볼 때</b><span>${escapeHTML(watchFor.slice(0, 2).join(' · '))}</span></div>
      </div>

      <section class="action-roadmap" aria-labelledby="roadmap-title">
        <div class="section-row"><div><small>AI ACTION PLAN</small><h3 id="roadmap-title">지금부터 세 단계만 볼게요</h3></div><span>약 30초</span></div>
        <ol>${steps.map((step, index) => `<li><b>${index + 1}</b><span>${escapeHTML(step)}</span></li>`).join('')}</ol>
      </section>

      <section class="news-brief" aria-labelledby="news-title">
        <div class="section-row"><div><small>PUBLIC HEADLINES</small><h3 id="news-title">현 시점 관련 뉴스</h3></div><span>${newsItems.length}개 · ${escapeHTML(state.news?.cache || '—')}</span></div>
        <div class="news-list">${newsCards}</div>
        <p>헤드라인과 원문 링크만 수집했어요. 제목만으로 가격 원인을 확정하지 않습니다.</p>
      </section>

      <div class="reason-prompt">
        <p>지금 제일 걸리는 건 뭐예요?</p>
        <div class="reason-buttons">${reasons}</div>
        <div id="reason-response" class="reason-response" hidden></div>
      </div>

      <details class="evidence-details">
        <summary><span>숫자 근거와 모르는 것</span><b>궁금하면 보기</b></summary>
        <div class="evidence-title"><h3>공개 데이터로 확인했어요</h3><span>3개</span></div>
        <div class="signal-list">${signals}</div>
        <div class="unknown-box"><b>아직 모르는 것 · UNKNOWN</b><p>실시간 호가, 내 보유 수량·매수가, 뉴스가 실제 가격에 준 영향, 실제 체결 가능성은 현재 연결되지 않았어요.</p></div>
        <p class="agent-note">${escapeHTML(companionText)}</p>
        <div class="evidence-links">
          <a href="${escapeHTML(market.sourceUrl)}" target="_blank" rel="noreferrer">${escapeHTML(market.provider)} 원문 ↗</a>
          ${newsItems[0] ? `<a href="${escapeHTML(newsItems[0].url)}" target="_blank" rel="noreferrer">최신 뉴스 원문 확인 ↗</a>` : ''}
          <a href="https://www.fsc.go.kr/po020201/75646" target="_blank" rel="noreferrer">KPS-REG-FSC-004 · 단정 방지 근거 ↗</a>
          <a href="https://www.kakaopaysec.com/business/retail/dynamicPage.do" target="_blank" rel="noreferrer">KPS-OFF-BUS-003 · 쉬운 투자 경험 ↗</a>
        </div>
      </details>

      <button class="personalize-button" type="button" data-action="toggle-criteria"><span>내 기준 하나만 넣고 다시 보기</span><b>＋</b></button>
      <div id="criteria-panel" class="criteria-panel" hidden>
        <p>계좌를 연결하지 않습니다. 비교에 필요한 가격 하나만 직접 입력해요.</p>
        <div class="criteria-row">
          <label><span>${escapeHTML(personalLabel)}</span><input id="basis-price" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="${escapeHTML(personalPlaceholder)}"></label>
          <button type="button" data-action="apply-basis">비교하기</button>
        </div>
        <p id="personal-result" class="personal-result" hidden></p>
      </div>

      <div class="decision-actions">
        <button class="primary" type="button" data-decision="pause">${escapeHTML(decisionLabel)}</button>
        <button class="secondary" type="button" data-decision="chart">차트로 돌아가서 공개 근거 다시 보기</button>
      </div>
      <p id="decision-confirmation" class="decision-note">이 버튼은 주문이 아니라 내 판단 메모만 남깁니다.</p>
      <button class="restart-flow" type="button" data-action="restart-flow">처음 질문부터 다시 보기</button>
      </div>`;
    $('#coach-content').setAttribute('aria-busy', 'false');
    if (selectedChoice) {
      renderPlanResult(selectedChoice);
      setCoachProgress(3);
    }
  }

  function renderIntentQuestion() {
    state.side = null;
    state.dilemma = null;
    state.planChoice = null;
    state.companion = null;
    state.reason = null;
    state.evidenceFocus = null;
    state.decisionChoice = null;
    setCoachProgress(1);
    if ($('#intent-picker')) $('#intent-picker').hidden = false;
    if ($('#coach-mode')) $('#coach-mode').textContent = 'AI · 고민 하나만 선택';
    $('#coach-content').setAttribute('aria-busy', 'false');
    $('#coach-content').innerHTML = `
      <div class="intent-options dilemma-options">
        <button type="button" data-dilemma="entry">
          <b>언제·얼마나 살지</b>
          <span>매수 판단 <i>→</i></span>
        </button>
        <button type="button" data-dilemma="exit">
          <b>언제 팔지</b>
          <span>매도 판단 <i>→</i></span>
        </button>
        <button type="button" data-dilemma="all">
          <b>둘 다 모르겠어요</b>
          <span>우선순위 판단 <i>→</i></span>
        </button>
      </div>`;
  }

  function applyReason(reason) {
    const output = $('#reason-response');
    if (!output) return;
    const [title, body] = reasonResponse(state.side, reason);
    $$('[data-coach-reason]').forEach((button) => {
      button.classList.toggle('selected', button.dataset.coachReason === reason);
    });
    output.hidden = false;
    output.innerHTML = `<b>${escapeHTML(title)}</b><p>${escapeHTML(body)}</p>`;
  }

  function renderCoachError(error) {
    const target = $('#analysis-after-plan') || $('#coach-content');
    target.hidden = false;
    target.innerHTML = `<div class="coach-error"><h2>판단에 쓸 공개 데이터를 불러오지 못했어요.</h2><p>${escapeHTML(error.message)}<br>이 상태에서는 매수·매도 방향을 만들지 않을게요.</p><button type="button" data-action="retry-coach">다시 불러오기</button></div>`;
    $('#coach-content').setAttribute('aria-busy', 'false');
  }

  async function refreshCoach(force = false, selectedChoice = state.planChoice) {
    $('#coach-content').setAttribute('aria-busy', 'true');
    const analysis = $('#analysis-after-plan');
    if (analysis) {
      analysis.hidden = false;
      analysis.innerHTML = '<div class="analysis-loading"><span></span><p>공개 시세와 최신 뉴스를 읽고<br>AI 판단 단계를 만들고 있어요.</p></div>';
    }
    try {
      await Promise.all([loadMarket(force), loadNews(force), loadHealth()]);
      await loadCompanion();
      renderDecisionStep();
    } catch (error) {
      renderCoachError(error);
    }
  }

  function openCoach() {
    const sheet = $('#coach-sheet');
    if (!sheet.open) {
      sheet.showModal();
      sheet.focus({ preventScroll: true });
    }
    renderIntentQuestion();
  }

  function chooseDilemma(dilemma) {
    if (!['entry', 'exit', 'all'].includes(dilemma)) return;
    state.dilemma = dilemma;
    state.side = dilemma === 'entry' ? 'buy' : dilemma === 'exit' ? 'sell' : 'both';
    state.planChoice = null;
    state.companion = null;
    renderPortfolioStep();
  }

  function setView(view) {
    state.currentView = view;
    $$('[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
    $$('[data-stock-view]').forEach((section) => {
      const active = section.dataset.stockView === view;
      section.hidden = !active;
      section.classList.toggle('active', active);
    });
  }

  function applyBasis() {
    const input = $('#basis-price');
    const output = $('#personal-result');
    const basis = Number(input?.value);
    const current = Number(state.market?.market?.price);
    if (!Number.isFinite(basis) || basis <= 0 || !Number.isFinite(current)) {
      output.hidden = false;
      output.textContent = '비교할 가격을 숫자로 입력해 주세요.';
      return;
    }
    const gap = ((current - basis) / basis) * 100;
    output.hidden = false;
    if (state.side === 'sell') {
      output.textContent = `내 매수가 대비 현재 공개값은 ${formatPercent(gap)}예요. 이 수치가 내가 미리 정한 손실·수익 실현 기준을 충족하는지 확인하세요.`;
    } else {
      output.textContent = `내가 생각한 가격보다 현재 공개값이 ${formatPercent(gap)} 차이 나요. 이 차이가 커도 조급함만으로 총액을 늘리지는 마세요.`;
    }
  }

  document.addEventListener('click', (event) => {
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) {
      setView(viewButton.dataset.view);
      if (viewButton.dataset.view === 'holding' && state.market) renderHolding(state.market);
      return;
    }

    const communityFilter = event.target.closest('[data-community-filter]');
    if (communityFilter) {
      const filter = communityFilter.dataset.communityFilter;
      $$('[data-community-filter]').forEach((button) => button.classList.toggle('active', button === communityFilter));
      $$('.community-post[data-community-sentiment]').forEach((post) => {
        post.hidden = filter !== 'all' && post.dataset.communitySentiment !== filter;
      });
      return;
    }

    const coachButton = event.target.closest('[data-open-coach]');
    if (coachButton) {
      openCoach(coachButton.dataset.openCoach);
      return;
    }

    const dilemmaButton = event.target.closest('[data-dilemma]');
    if (dilemmaButton) {
      chooseDilemma(dilemmaButton.dataset.dilemma);
      return;
    }

    if (event.target.closest('[data-action="dismiss-nudge"]')) {
      state.nudgeDismissed = true;
      $('#ai-nudge').hidden = true;
      return;
    }

    if (event.target.closest('[data-action="close-coach"]')) {
      $('#coach-sheet').close();
      return;
    }

    if (event.target.closest('[data-action="toggle-criteria"]')) {
      const panel = $('#criteria-panel');
      panel.hidden = !panel.hidden;
      event.target.closest('button').querySelector('b').textContent = panel.hidden ? '＋' : '−';
      if (!panel.hidden) $('#basis-price')?.focus();
      return;
    }

    if (event.target.closest('[data-action="apply-basis"]')) {
      applyBasis();
      return;
    }

    if (event.target.closest('[data-action="update-holding"]')) {
      if (state.market) renderHolding(state.market);
      return;
    }

    if (event.target.closest('[data-action="save-options"]')) {
      const button = event.target.closest('button');
      button.textContent = '✓ 이 조건으로 기억했어요';
      button.classList.add('saved');
      return;
    }

    if (event.target.closest('[data-action="analyze-portfolio"]')) {
      createTimingReport();
      return;
    }

    if (event.target.closest('[data-action="show-action-plan"]')) {
      renderActionPlan();
      return;
    }

    const reasonButton = event.target.closest('[data-coach-reason]');
    if (reasonButton) {
      chooseReason(reasonButton.dataset.coachReason);
      return;
    }

    const evidenceButton = event.target.closest('[data-evidence-focus]');
    if (evidenceButton) {
      chooseEvidence(evidenceButton.dataset.evidenceFocus);
      return;
    }

    if (event.target.closest('[data-action="evidence-next"]')) {
      if (!state.evidenceFocus) return;
      $('#coach-content').setAttribute('aria-busy', 'true');
      $('#coach-content').innerHTML = '<div class="stage-loading"><span></span><p>내 응답과 공개 근거를 함께 보고<br>결정 방법을 정리하고 있어요.</p></div>';
      loadCoachData(false).then(() => renderDecisionStep()).catch((error) => renderCoachError(error));
      return;
    }

    const decisionButton = event.target.closest('[data-decision-choice]');
    if (decisionButton) {
      state.decisionChoice = decisionButton.dataset.decisionChoice;
      $$('.decision-choice-list button').forEach((button) => button.classList.toggle('selected', button === decisionButton));
      const response = $('#decision-response');
      if (response) {
        const label = decisionButton.querySelector('b')?.textContent || '선택';
        response.hidden = false;
        response.innerHTML = `<b>${escapeHTML(label)}로 기록했어요.</b><p>주문은 실행되지 않았어요. 지금 정한 이유와 조건이 바뀌면 다시 확인해요.</p>`;
      }
      return;
    }

    if (event.target.closest('[data-action="restart-flow"]')) {
      renderIntentQuestion();
      return;
    }

    const planButton = event.target.closest('[data-plan-choice]');
    if (planButton) {
      applyPlanChoice(planButton.dataset.planChoice);
      return;
    }

    if (event.target.closest('[data-action="retry-coach"]')) {
      refreshCoach(true, state.planChoice);
      return;
    }

    if (event.target.closest('[data-action="restart-flow"]')) {
      renderIntentQuestion();
      return;
    }

    const decision = event.target.closest('[data-decision]');
    if (decision) {
      if (decision.dataset.decision === 'chart') {
        $('#coach-sheet').close();
        setView('chart');
        return;
      }
      const confirmation = $('#decision-confirmation');
      confirmation.innerHTML = '<b>판단 메모를 남겼어요.</b> 실제 주문은 실행되지 않았습니다. 최신 정보가 달라지면 이 판단을 버리고 다시 확인하세요.';
      decision.textContent = '✓ 다시 확인하기로 정했어요';
      setCoachProgress(4);
      return;
    }

    if (event.target.closest('#watch-button')) {
      const button = $('#watch-button');
      const next = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(next));
      button.textContent = next ? '★' : '☆';
    }
  });

  $('#coach-sheet').addEventListener('click', (event) => {
    if (event.target === $('#coach-sheet')) $('#coach-sheet').close();
  });

  async function bootstrap() {
    setIdentity();
    state.behavior = behaviorEngine
      ? behaviorEngine.analyzeSession(behaviorEngine.makeSession({ asset: state.name, symbol: state.symbol }))
      : { triggered: true };
    const nudge = $('#ai-nudge');
    if (!state.behavior.triggered) {
      nudge.hidden = true;
    } else {
      nudge.classList.add('waiting');
      setTimeout(() => nudge.classList.remove('waiting'), 900);
    }
    loadHealth();
    loadMarket().catch(() => {});
    loadNews();
    if (params.has('coach')) setTimeout(() => openCoach(), 180);
  }

  bootstrap();
})();
