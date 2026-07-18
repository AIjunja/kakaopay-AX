from __future__ import annotations

import unittest

from server import ADVICE_OUTPUT_PATTERN, _fallback_companion, _sanitize_model_text


class CompanionSafetyTests(unittest.TestCase):
    def test_direct_advice_patterns_are_rejected(self) -> None:
        samples = [
            "지금 매수하세요.",
            "매수하는 게 좋습니다.",
            "80,000원에서 사세요.",
            "오를 가능성이 큽니다.",
            "수익을 보장합니다.",
        ]
        for sample in samples:
            self.assertIsNotNone(ADVICE_OUTPUT_PATTERN.search(sample), sample)

    def test_fallback_is_a_question_not_an_order(self) -> None:
        result = _fallback_companion(
            {
                "intent": {
                    "side": "buy",
                    "asset": "삼성전자",
                    "horizon": "today",
                    "priority": "price",
                },
                "market": {"derived": {"rangePositionPct": 80}},
            }
        )
        combined = " ".join(str(value) for value in result.values())
        self.assertEqual(result["mode"], "rule_fallback")
        self.assertIsNone(ADVICE_OUTPUT_PATTERN.search(combined))
        self.assertIn("예측은 아니에요", result["observation"])
        self.assertIn("timingLabel", result)
        self.assertEqual(len(result["actionPlan"]), 3)

    def test_portfolio_weight_changes_timing_direction(self) -> None:
        result = _fallback_companion(
            {
                "intent": {"dilemma": "all", "side": "both", "asset": "삼성전자"},
                "portfolio": {"holdingShares": 38, "averagePrice": 210000, "stockWeightPct": 32, "availableCash": 10000000},
                "market": {"market": {"price": 255000, "changePct": -8.27}, "derived": {"rangePositionPct": 15.7}},
                "news": {"items": []},
            }
        )
        self.assertEqual(result["timing"], "BOTH_REBALANCE")
        self.assertEqual(result["stance"], "SELL_CHECK")
        self.assertIn("비중 정리", result["timingLabel"])

    def test_model_advice_is_rewritten_as_a_review_signal(self) -> None:
        samples = [
            "지금 매수하세요.",
            "매도하는 게 유리합니다.",
            "오를 가능성이 큽니다.",
            "수익을 보장합니다.",
        ]
        for sample in samples:
            rewritten = _sanitize_model_text(sample)
            self.assertIsNone(ADVICE_OUTPUT_PATTERN.search(rewritten), rewritten)


if __name__ == "__main__":
    unittest.main()
