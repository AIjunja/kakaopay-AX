from __future__ import annotations

import unittest

from toss_market_service import normalize_toss_symbol, parse_toss_snapshot


class TossMarketServiceTests(unittest.TestCase):
    def test_symbol_mapping(self) -> None:
        self.assertEqual(normalize_toss_symbol("005930.KS"), "005930")
        self.assertEqual(normalize_toss_symbol("INTC"), "INTC")

    def test_parse_snapshot_matches_frontend_contract(self) -> None:
        prices = {"result": [{"symbol": "INTC", "timestamp": "2026-07-18T10:05:00+09:00", "lastPrice": "101", "currency": "USD"}]}
        minute = {"result": {"candles": [
            {"timestamp": "2026-07-18T10:00:00+09:00", "openPrice": "100", "highPrice": "102", "lowPrice": "99", "closePrice": "100", "volume": "10", "currency": "USD"},
            {"timestamp": "2026-07-18T10:05:00+09:00", "openPrice": "100", "highPrice": "103", "lowPrice": "100", "closePrice": "101", "volume": "20", "currency": "USD"},
        ]}}
        daily = {"result": {"candles": [
            {"timestamp": "2026-07-17T09:00:00+09:00", "openPrice": "98", "highPrice": "101", "lowPrice": "97", "closePrice": "100", "volume": "100", "currency": "USD"},
            {"timestamp": "2026-07-18T09:00:00+09:00", "openPrice": "100", "highPrice": "103", "lowPrice": "99", "closePrice": "101", "volume": "120", "currency": "USD"},
        ]}}
        result = parse_toss_snapshot(requested_symbol="INTC", prices_payload=prices, minute_payload=minute, daily_payload=daily, now=1784336700)
        self.assertEqual(result["provider"], "Toss Securities Open API")
        self.assertEqual(result["market"]["changePct"], 1.0)
        self.assertEqual(len(result["series"]), 2)


if __name__ == "__main__":
    unittest.main()
