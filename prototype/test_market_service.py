from __future__ import annotations

import unittest

from market_service import MarketDataError, normalize_symbol, parse_chart_payload


FIXTURE = {
    "chart": {
        "error": None,
        "result": [
            {
                "meta": {
                    "symbol": "005930.KS",
                    "currency": "KRW",
                    "exchangeName": "KSC",
                    "instrumentType": "EQUITY",
                    "exchangeTimezoneName": "Asia/Seoul",
                    "regularMarketPrice": 102.0,
                    "chartPreviousClose": 100.0,
                    "regularMarketTime": 1_700_000_900,
                },
                "timestamp": [1_700_000_000, 1_700_000_900],
                "indicators": {
                    "quote": [
                        {
                            "close": [100.0, 102.0],
                            "high": [101.0, 103.0],
                            "low": [99.0, 100.0],
                            "volume": [10, 20],
                        }
                    ]
                },
            }
        ],
    }
}


class MarketServiceTests(unittest.TestCase):
    def test_normalize_symbol(self) -> None:
        self.assertEqual(normalize_symbol(" 005930.ks "), "005930.KS")
        with self.assertRaises(MarketDataError):
            normalize_symbol("../../secret")

    def test_parse_chart_payload_preserves_provenance_and_freshness(self) -> None:
        result = parse_chart_payload(FIXTURE, now=1_700_001_000)
        self.assertEqual(result["symbol"], "005930.KS")
        self.assertEqual(result["market"]["changePct"], 2.0)
        self.assertEqual(result["market"]["freshness"], "RECENT")
        self.assertEqual(result["provider"], "Yahoo Finance public chart")
        self.assertEqual(len(result["series"]), 2)

    def test_empty_result_is_a_safe_error(self) -> None:
        with self.assertRaises(MarketDataError) as context:
            parse_chart_payload({"chart": {"result": [], "error": None}})
        self.assertEqual(context.exception.code, "EMPTY_MARKET_DATA")


if __name__ == "__main__":
    unittest.main()
