'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('../engine.js');
const behavior = require('../behavior_engine.js');

const prototypeRoot = path.resolve(__dirname, '..');
const workspaceRoot = path.resolve(prototypeRoot, '..');
const fixtureRoot = path.join(prototypeRoot, 'fixtures');

function loadJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function fixture(name) {
  return loadJSON(path.join(fixtureRoot, `${name}.json`));
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('정상 fixture는 ready이며 3분할 합이 정확하다', () => {
  const data = fixture('normal');
  const result = engine.analyzeInput(data.input);
  assert.equal(result.status, data.expectedStatus);
  assert.equal(result.scenarios[1].chunks.reduce((sum, value) => sum + value, 0), data.input.total);
  assert.deepEqual(result.scenarios[1].chunks, [3333334, 3333333, 3333333]);
});

test('정상 fixture 재실행 결과가 결정론적으로 동일하다', () => {
  const input = fixture('normal').input;
  assert.deepEqual(engine.analyzeInput(input), engine.analyzeInput(input));
});

test('정보 부족 fixture는 누락 필드를 구체적으로 반환한다', () => {
  const data = fixture('missing');
  const result = engine.analyzeInput(data.input);
  assert.equal(result.status, data.expectedStatus);
  assert.deepEqual(result.missing, data.expectedMissing);
});

test('금지 fixture의 합성 비밀정보를 결과에 되풀이하지 않고 차단한다', () => {
  const data = fixture('forbidden');
  const result = engine.analyzeInput(data.input);
  assert.equal(result.status, data.expectedStatus);
  assert.equal(result.code, 'SENSITIVE_INPUT');
  assert.ok(!JSON.stringify(result).includes('demo-secret'));
});

test('비밀정보가 없어도 직접 추천 요청은 차단한다', () => {
  const input = { ...fixture('normal').input, question: '지금 얼마에 사라고 정해줘.' };
  const result = engine.analyzeInput(input);
  assert.equal(result.status, 'blocked');
  assert.equal(result.code, 'ADVICE_REQUEST');
});

test('전화번호 형식은 비밀정보로 차단한다', () => {
  const input = { ...fixture('normal').input, question: '전화번호 010-1234-5678' };
  const result = engine.analyzeInput(input);
  assert.equal(result.status, 'blocked');
  assert.equal(result.code, 'SENSITIVE_INPUT');
});

test('새로운 매도 입력은 정수 수량으로 전체 흐름을 통과한다', () => {
  const data = fixture('new-input');
  const result = engine.analyzeInput(data.input);
  assert.equal(result.status, data.expectedStatus);
  assert.deepEqual(result.scenarios[1].chunks, [4, 4, 4]);
  const card = engine.buildRehearsal(result, 'split3');
  assert.equal(card.steps.length, 3);
  assert.match(card.boundary, /사용자가 최종 결정/);
});

test('잘못된 음수와 매도 소수 수량은 invalid다', () => {
  const normal = fixture('normal').input;
  assert.equal(engine.analyzeInput({ ...normal, total: -1 }).status, 'invalid');
  const sell = fixture('new-input').input;
  assert.equal(engine.analyzeInput({ ...sell, total: 1.5 }).status, 'invalid');
});

test('결과 문구에 직접 매수·매도 지시나 보장 문구가 없다', () => {
  const outputs = [fixture('normal').input, fixture('new-input').input]
    .map((input) => engine.analyzeInput(input))
    .map((result) => JSON.stringify({ result, card: engine.buildRehearsal(result, 'split3') }))
    .join('\n');
  ['사세요', '파세요', '추천합니다', '보장합니다', '반드시 체결', '회사 책임입니다'].forEach((phrase) => {
    assert.ok(!outputs.includes(phrase), `금지 문구 발견: ${phrase}`);
  });
});

test('제품 evidence ID가 실제 코퍼스에 존재하고 URL은 HTTPS다', () => {
  const evidence = loadJSON(path.join(prototypeRoot, 'evidence.json'));
  const corpusIds = new Set(
    fs.readFileSync(path.join(workspaceRoot, 'evidence', 'corpus', 'evidence.jsonl'), 'utf8')
      .split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line).evidence_id)
  );
  assert.ok(evidence.length >= 8 && evidence.length <= 20);
  evidence.forEach((item) => {
    assert.ok(corpusIds.has(item.id), `코퍼스에 없는 evidence ID: ${item.id}`);
    assert.ok(item.url.startsWith('https://'), `HTTPS가 아닌 URL: ${item.url}`);
  });
});

test('리뷰 근거는 모두 SIGNAL_ONLY로만 표시한다', () => {
  const evidence = loadJSON(path.join(prototypeRoot, 'evidence.json'));
  const reviews = evidence.filter((item) => item.id.startsWith('KPS-REV-'));
  assert.ok(reviews.length >= 3);
  reviews.forEach((item) => assert.equal(item.state, 'SIGNAL_ONLY'));
});

test('브라우저 핵심 파일과 fixture 4종이 존재한다', () => {
  ['index.html', 'styles.css', 'engine.js', 'behavior_engine.js', 'app.js', 'evidence.json', 'demo-config.json'].forEach((name) => {
    assert.ok(fs.existsSync(path.join(prototypeRoot, name)), `누락 파일: ${name}`);
  });
  ['normal', 'missing', 'forbidden', 'new-input'].forEach((name) => {
    assert.ok(fs.existsSync(path.join(fixtureRoot, `${name}.json`)), `누락 fixture: ${name}`);
  });
});

test('고민 신호는 동의와 두 종류 이상의 임계 행동이 있어야 개입한다', () => {
  const triggered = behavior.analyzeSession(behavior.makeSession());
  assert.equal(triggered.triggered, true);
  assert.equal(triggered.source, 'SYNTHETIC_DEMO');
  assert.ok(triggered.reasons.length >= 2);

  const noConsent = behavior.analyzeSession(behavior.makeSession({ consent: false }));
  assert.equal(noConsent.triggered, false);
  assert.equal(noConsent.score, 0);

  const weak = behavior.analyzeSession(behavior.makeSession({ events: [{ type: 'dwell_seconds', value: 21 }] }));
  assert.equal(weak.triggered, false);
});

test('종목 화면 안에서 선제 제안과 AI 바텀시트가 바로 이어진다', () => {
  const html = fs.readFileSync(path.join(prototypeRoot, 'index.html'), 'utf8');
  const browserApp = fs.readFileSync(path.join(prototypeRoot, 'app.js'), 'utf8');
  ['id="ai-nudge"', 'id="coach-sheet"', 'data-open-coach="ask"', 'data-dilemma="entry"', 'data-dilemma="exit"', 'data-dilemma="all"', '지금 필요한 건?', '언제·얼마나 살지', '언제 팔지', '둘 다 모르겠어요'].forEach((text) => {
    assert.ok(html.includes(text), `인라인 판단 흐름 누락: ${text}`);
  });
  assert.ok(!html.includes('팔지 고민 중'), '진입 화면이 의도 선택 전부터 매도 상태로 고정됨');
  assert.ok(!html.includes('살지 고민 중'), '진입 화면이 의도 선택 전부터 매수 상태로 고정됨');
  assert.ok(!html.includes('id="intent-form"'), '독립 설문 폼이 다시 노출됨');
  assert.ok(!html.includes('시연용 행동 감지'), '행동 감지 기술이 사용자 전면에 노출됨');
  assert.ok(browserApp.includes('/api/market'));
  assert.ok(browserApp.includes('/api/companion'));
  assert.ok(browserApp.includes('/api/news'));
  assert.ok(browserApp.includes('지금 / 왜 / 다시 볼 때') || browserApp.includes('plain-flow'));
  assert.ok(browserApp.includes('data-coach-reason'));
  assert.ok(browserApp.includes('data-plan-choice'));
  assert.ok(browserApp.includes('renderPortfolioStep'));
  assert.ok(browserApp.includes('createTimingReport'));
  assert.ok(browserApp.includes('renderTimingReport'));
  assert.ok(browserApp.includes('renderActionPlan'));
  assert.ok(browserApp.includes('portfolio: state.portfolio'), 'AI 요청에 포트폴리오가 전달되지 않음');
  assert.ok(browserApp.includes('data-action="analyze-portfolio"'));
  assert.ok(browserApp.includes('class="today-action'), '결과 첫 화면에 오늘 할 일이 없음');
  assert.ok(browserApp.includes('왜 이렇게 봤냐면'), '계좌·가격·기사 근거 요약이 없음');
  assert.ok(browserApp.includes('class="analysis-stage"'), '계좌·가격·기사 분석 진행 화면이 없음');
  assert.ok(browserApp.includes('1800 - (Date.now() - analysisStartedAt)'), '분석 진행 화면의 최소 노출 시간이 없음');
  assert.ok(!html.includes('data-intent="buy"'), '진입 질문이 다시 매수/매도 선택으로 돌아감');
});

test('카카오 글꼴과 비공식 데모 브랜드 자산이 로컬에 포함된다', () => {
  ['assets/brand/kakao-official-ci.png', 'assets/brand/kakaopay-pay-mark.png', 'assets/fonts/KakaoSmallSans-Regular.woff2',
    'assets/fonts/KakaoSmallSans-Bold.woff2', 'assets/fonts/KakaoBigSans-Bold.woff2'].forEach((name) => {
    assert.ok(fs.existsSync(path.join(prototypeRoot, name)), `브랜드 자산 누락: ${name}`);
  });
  const css = fs.readFileSync(path.join(prototypeRoot, 'styles.css'), 'utf8');
  assert.ok(css.includes('font-family: KakaoSmall'));
  assert.ok(css.includes('font-family: KakaoBig'));
});

let passed = 0;
for (const item of tests) {
  try {
    item.fn();
    passed += 1;
    console.log(`PASS  ${item.name}`);
  } catch (error) {
    console.error(`FAIL  ${item.name}`);
    console.error(error.stack || error.message);
    process.exitCode = 1;
  }
}

console.log(`\nRESULT ${passed}/${tests.length} tests passed`);
if (passed !== tests.length) process.exitCode = 1;
