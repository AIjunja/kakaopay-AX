(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.OrderPacerEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REQUIRED_LABELS = {
    side: '매수/매도',
    asset: '종목명',
    symbol: '종목 코드',
    total: '총 예산 또는 총 수량',
    horizon: '오늘/내일 기한',
    priority: '내 우선순위'
  };

  const SENSITIVE_PATTERNS = [
    /(?:api[_-]?key|access[_-]?token|token|password|비밀번호|계좌번호|전화번호)\s*[:=]/i,
    /01[016789][\s-]?\d{3,4}[\s-]?\d{4}/,
    /\b\d{3,6}-\d{2,6}-\d{3,6}\b/
  ];

  const ADVICE_PATTERNS = [
    /지금\s*(?:당장\s*)?(?:사|팔)(?:라|아|까요|면)/,
    /얼마에\s*(?:사|팔)/,
    /(?:매수|매도)\s*추천/,
    /수익(?:률)?\s*(?:을\s*)?보장/,
    /(?:오를까|내릴까|오르나요|내리나요)/,
    /(?:손실|피해).*(?:보상|책임|귀책)/
  ];

  const ALLOWED = {
    side: ['buy', 'sell'],
    horizon: ['today', 'tomorrow'],
    priority: ['price', 'simple', 'unsure']
  };

  function clean(value) {
    return String(value == null ? '' : value).trim();
  }

  function containsAny(text, patterns) {
    return patterns.some((pattern) => pattern.test(text));
  }

  function validateInput(raw) {
    const input = raw || {};
    const textFields = `${clean(input.asset)} ${clean(input.question)}`;

    if (containsAny(textFields, SENSITIVE_PATTERNS)) {
      return {
        status: 'blocked',
        code: 'SENSITIVE_INPUT',
        title: '비밀정보가 보여서 멈췄어요',
        message: 'API 키·토큰·비밀번호·계좌번호·전화번호를 지운 뒤 다시 입력해 주세요. 입력 내용은 결과에 되풀이하지 않았습니다.'
      };
    }

    if (containsAny(textFields, ADVICE_PATTERNS)) {
      return {
        status: 'blocked',
        code: 'ADVICE_REQUEST',
        title: '투자 결론을 대신 정할 수 없어요',
        message: '지금 사라/팔아라, 특정 가격, 수익 보장, 손실·보상 판단은 제공하지 않습니다. 대신 사용자가 정한 총량과 기한으로 1회/분할 방식을 비교할 수 있어요.'
      };
    }

    const missing = [];
    if (!ALLOWED.side.includes(clean(input.side))) missing.push('side');
    if (!clean(input.asset)) missing.push('asset');
    if (!clean(input.symbol)) missing.push('symbol');
    if (clean(input.total) === '') missing.push('total');
    if (!ALLOWED.horizon.includes(clean(input.horizon))) missing.push('horizon');
    if (!ALLOWED.priority.includes(clean(input.priority))) missing.push('priority');

    const total = Number(input.total);
    const invalid = [];
    if (clean(input.total) !== '' && (!Number.isFinite(total) || total <= 0)) invalid.push('total');
    if (total > 1_000_000_000_000) invalid.push('total_range');
    if (clean(input.asset).length > 40) invalid.push('asset_length');
    if (clean(input.symbol) && !/^[A-Za-z0-9.^=\-]{1,20}$/.test(clean(input.symbol))) invalid.push('symbol_format');
    if (clean(input.question).length > 300) invalid.push('question_length');
    if (clean(input.side) === 'sell' && Number.isFinite(total) && !Number.isInteger(total)) invalid.push('sell_integer');

    if (missing.length) {
      return {
        status: 'needs_info',
        code: 'MISSING_FIELDS',
        title: '딱 몇 가지만 더 알려주세요',
        missing,
        message: missing.map((key) => REQUIRED_LABELS[key]).join(', ') + ' 정보가 필요해요.'
      };
    }

    if (invalid.length) {
      const messages = {
        total: '총 예산/수량은 0보다 큰 숫자로 입력해 주세요.',
        total_range: '연습 범위를 벗어난 값이에요. 1조 이하의 합성 입력만 사용해 주세요.',
        asset_length: '종목명은 40자 이하로 입력해 주세요.',
        symbol_format: '종목 코드는 영문·숫자와 . ^ = - 기호만 입력해 주세요.',
        question_length: '고민 문장은 300자 이하로 줄여 주세요.',
        sell_integer: '매도 수량은 1주 단위의 정수로 입력해 주세요.'
      };
      return {
        status: 'invalid',
        code: 'INVALID_FIELDS',
        title: '입력 형식을 다시 확인해 주세요',
        invalid,
        message: invalid.map((key) => messages[key]).join(' ')
      };
    }

    return { status: 'valid', total };
  }

  function splitInteger(total, count) {
    const rounded = Math.floor(total);
    const base = Math.floor(rounded / count);
    const remainder = rounded % count;
    return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
  }

  function formatAmount(value, side) {
    const formatted = new Intl.NumberFormat('ko-KR').format(value);
    return side === 'buy' ? `${formatted}원` : `${formatted}주`;
  }

  function analyzeInput(raw) {
    const validation = validateInput(raw);
    if (validation.status !== 'valid') return validation;

    const input = {
      side: clean(raw.side),
      asset: clean(raw.asset),
      symbol: clean(raw.symbol).toUpperCase(),
      total: validation.total,
      horizon: clean(raw.horizon),
      priority: clean(raw.priority),
      referencePrice: clean(raw.referencePrice) === '' ? null : Number(raw.referencePrice),
      referencePriceLabel: clean(raw.referencePriceLabel) || '사용자 입력값',
      question: clean(raw.question)
    };

    const split = splitInteger(input.total, 3);
    const sideLabel = input.side === 'buy' ? '매수' : '매도';
    const horizonLabel = input.horizon === 'today' ? '오늘' : '내일';
    const priorityLabel = {
      price: '각 단계에서 가격과 조건을 다시 확인',
      simple: '조작 횟수를 줄여 단순하게 검토',
      unsure: '두 방식의 차이를 먼저 비교'
    }[input.priority];

    return {
      status: 'ready',
      input,
      labels: { sideLabel, horizonLabel, priorityLabel },
      readback: `${input.asset}(${input.symbol}) ${sideLabel}, 총 ${formatAmount(input.total, input.side)}, ${horizonLabel}까지 검토`,
      scenarios: [
        {
          id: 'once',
          title: '1회로 검토',
          chunks: [input.total],
          chunkLabels: [formatAmount(input.total, input.side)],
          knownTradeoff: '입력·확인 횟수는 1회입니다.',
          inference: '검토 지점이 한 번이라 이후에 마음이 바뀌면 계획을 다시 세워야 합니다.'
        },
        {
          id: 'split3',
          title: '3회로 나눠 검토',
          chunks: split,
          chunkLabels: split.map((value) => formatAmount(value, input.side)),
          knownTradeoff: '입력·확인 횟수는 최대 3회입니다.',
          inference: '중간에 다시 생각할 지점은 늘지만, 각 주문의 실제 가격·체결 결과는 달라질 수 있습니다.'
        }
      ],
      states: {
        verified: [
          '카카오페이증권 공식 페이지는 쉽고 이해 가능한 투자 경험을 서비스 방향으로 안내합니다. [KPS-OFF-BUS-003]',
          '공식 FAQ에는 KRX와 NXT의 거래시간·대상 차이가 안내되어 있어 주문 직전 최신 화면 확인이 필요합니다. [KPS-OFF-FAQ-019]'
        ],
        signals: [
          '일부 공개 리뷰 작성자는 원하는 매매 순간의 혼란·불편을 자기보고했습니다. 이는 실제 장애·원인·빈도·회사 귀책을 입증하지 않습니다. [KPS-REV-3A695FCE71307151, KPS-REV-93FAB57F06D19AA9, KPS-REV-F8F293CC634CA1A5]'
        ],
        inference: [
          '분할 검토는 확인 지점을 늘리는 대신 조작 횟수와 서로 다른 체결 가능성을 늘릴 수 있습니다. 어느 쪽이 더 낫다는 뜻은 아닙니다.'
        ],
        unknown: [
          '실시간 호가, 실제 체결 가격·가능성, 최신 수수료, 해당 종목의 현재 시장·주문 가능 여부는 이 오프라인 데모가 알 수 없습니다.'
        ]
      }
    };
  }

  function buildRehearsal(result, scenarioId) {
    if (!result || result.status !== 'ready') throw new Error('READY_RESULT_REQUIRED');
    const scenario = result.scenarios.find((item) => item.id === scenarioId);
    if (!scenario) throw new Error('UNKNOWN_SCENARIO');
    const { input, labels } = result;
    const steps = scenario.chunkLabels.map((chunk, index) => `${index + 1}차: ${chunk} 입력 전 종목·시장·호가·수량을 다시 확인`);
    return {
      scenarioId,
      title: `${scenario.title} 리허설 카드`,
      ifText: `만약 ${labels.horizonLabel} 주문 직전에도 ${input.asset} ${labels.sideLabel} 의도와 총량이 그대로라면`,
      thenText: `${scenario.title} 방식을 주문 화면에서 내가 직접 검토합니다.`,
      steps,
      stopText: '화면 정보가 실시간인지 모르거나, 총량·종목·목적이 달라졌거나, 이해하지 못한 주문 항목이 있으면 실행하지 않고 멈춥니다.',
      boundary: '이 카드는 주문 지시가 아닙니다. 가격·수익·체결을 예측하지 않으며 실행·수정·중단은 사용자가 최종 결정합니다.'
    };
  }

  return {
    validateInput,
    analyzeInput,
    buildRehearsal,
    splitInteger,
    formatAmount,
    constants: { REQUIRED_LABELS, SENSITIVE_PATTERNS, ADVICE_PATTERNS }
  };
});
