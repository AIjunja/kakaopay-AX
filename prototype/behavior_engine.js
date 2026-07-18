(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.OrderPacerBehavior = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RULES = {
    dwell_seconds: { threshold: 20, points: 30, label: (value) => `종목 화면을 ${value}초 보고 있어요` },
    stock_revisit: { threshold: 2, points: 20, label: (value) => `같은 종목을 ${value}번 다시 열었어요` },
    community_open: { threshold: 2, points: 25, label: (value) => `커뮤니티를 ${value}번 확인했어요` },
    order_sheet_close: { threshold: 1, points: 25, label: (value) => `주문 화면을 ${value}번 닫았어요` }
  };

  const DEMO_SESSION = {
    source: 'SYNTHETIC_DEMO',
    consent: true,
    asset: '삼성전자',
    symbol: '005930.KS',
    events: [
      { type: 'dwell_seconds', value: 46 },
      { type: 'stock_revisit', value: 3 },
      { type: 'community_open', value: 4 },
      { type: 'order_sheet_close', value: 2 }
    ]
  };

  function cleanEvent(raw) {
    if (!raw || !Object.prototype.hasOwnProperty.call(RULES, raw.type)) return null;
    const value = Number(raw.value);
    if (!Number.isFinite(value) || value < 0) return null;
    return { type: raw.type, value: Math.min(value, 3600) };
  }

  function analyzeSession(raw) {
    const session = raw || {};
    const consent = session.consent === true;
    const events = (Array.isArray(session.events) ? session.events : []).map(cleanEvent).filter(Boolean);
    const reasons = [];
    let score = 0;

    if (consent) {
      events.forEach((event) => {
        const rule = RULES[event.type];
        if (event.value >= rule.threshold) {
          score += rule.points;
          reasons.push({ type: event.type, value: event.value, label: rule.label(event.value), points: rule.points });
        }
      });
    }

    return {
      source: session.source === 'FIRST_PARTY_EVENT' ? 'FIRST_PARTY_EVENT' : 'SYNTHETIC_DEMO',
      consent,
      asset: String(session.asset || '').trim().slice(0, 40),
      symbol: String(session.symbol || '').trim().toUpperCase().slice(0, 20),
      score: Math.min(score, 100),
      triggered: consent && score >= 50 && reasons.length >= 2,
      reasons,
      eventCount: events.length
    };
  }

  function makeSession(overrides) {
    return {
      ...DEMO_SESSION,
      ...(overrides || {}),
      events: Array.isArray(overrides?.events) ? overrides.events : DEMO_SESSION.events.map((event) => ({ ...event }))
    };
  }

  return { analyzeSession, makeSession, constants: { RULES, DEMO_SESSION } };
});
