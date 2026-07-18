import assert from "node:assert/strict";
import { __test } from "./index.js";

const payload = {
  intent: { dilemma: "all", side: "both", asset: "삼성전자" },
  portfolio: { holdingShares: 38, averagePrice: 210000, stockWeightPct: 32, availableCash: 10000000 },
  market: { market: { price: 255000, changePct: -8.27 }, derived: { rangePositionPct: 15.7 } },
  news: { items: [{ title: "sample" }] },
};

const report = __test.deterministicReport(payload);
assert.equal(report.stance, "SELL_CHECK");
assert.equal(report.timing, "BOTH_REBALANCE");
assert.equal(report.actionPlan.length, 3);
assert.match(report.timingLabel, /비중 정리/);
assert.equal(__test.cleanSymbol("005930.ks"), "005930.KS");
assert.throws(() => __test.cleanSymbol("<script>"));
assert.doesNotMatch(__test.sanitizeText("지금 매수하세요"), /매수하세요/);

console.log("WORKER_TESTS_OK");
