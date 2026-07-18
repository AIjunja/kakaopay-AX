import assert from "node:assert/strict";
import { __test } from "./index.js";

const payload = {
  intent: { dilemma: "all", side: "both", asset: "삼성전자" },
  portfolio: { holdingShares: 38, averagePrice: 210000, stockWeightPct: 32, availableCash: 10000000 },
  market: { market: { price: 255000, changePct: -8.27 }, derived: { rangePositionPct: 15.7 } },
  news: { items: [{ title: "sample" }] },
};

const reports = Object.fromEntries(["entry", "exit", "all"].map((dilemma) => [dilemma, __test.deterministicReport({
  ...payload,
  intent: { ...payload.intent, dilemma, side: dilemma === "entry" ? "buy" : dilemma === "exit" ? "sell" : "both" },
})]));
assert.equal(reports.entry.timing, "ENTER_WAIT");
assert.equal(reports.entry.actionValue, "0원 · 보류");
assert.equal(reports.exit.timing, "EXIT_PARTIAL");
assert.match(reports.exit.actionValue, /10주/);
assert.equal(reports.all.timing, "BOTH_REBALANCE");
assert.match(reports.all.actionValue, /매수 보류/);
assert.equal(new Set(Object.values(reports).map((report) => report.timing)).size, 3, "선택별 결과가 같음");
assert.equal(new Set(Object.values(reports).map((report) => report.timingLabel)).size, 3, "선택별 헤드라인이 같음");
Object.values(reports).forEach((report) => assert.equal(report.actionPlan.length, 3));

const rss = `<?xml version="1.0"?><rss><channel><item><title>삼성전자 새 소식 - 테스트경제</title><link>https://news.google.com/articles/1</link><pubDate>Sat, 18 Jul 2026 02:00:00 GMT</pubDate><source url="https://example.com">테스트경제</source></item></channel></rss>`;
const parsedNews = __test.parseGoogleNews(rss);
assert.equal(parsedNews.length, 1);
assert.equal(parsedNews[0].title, "삼성전자 새 소식");
assert.equal(parsedNews[0].publisher, "테스트경제");
assert.equal(__test.cleanSymbol("005930.ks"), "005930.KS");
assert.throws(() => __test.cleanSymbol("<script>"));
assert.doesNotMatch(__test.sanitizeText("지금 매수하세요"), /매수하세요/);

console.log("WORKER_TESTS_OK");
