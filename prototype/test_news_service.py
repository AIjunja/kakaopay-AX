from __future__ import annotations

import unittest

from market_service import MarketDataError
from news_service import parse_news_feed


RSS = b"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item><title>Intel announces a new product</title><link>https://example.com/a</link><source>Example News</source><pubDate>Fri, 18 Jul 2026 01:00:00 GMT</pubDate></item>
  <item><title>Unsafe link is ignored</title><link>http://example.com/b</link></item>
</channel></rss>"""


class NewsServiceTests(unittest.TestCase):
    def test_parse_news_preserves_public_provenance(self) -> None:
        result = parse_news_feed(RSS, symbol="INTC")
        self.assertEqual(result["provider"], "Yahoo Finance public RSS")
        self.assertEqual(result["count"], 1)
        self.assertEqual(result["items"][0]["status"], "PUBLIC_HEADLINE")
        self.assertTrue(result["items"][0]["url"].startswith("https://"))

    def test_invalid_xml_is_safe_error(self) -> None:
        with self.assertRaises(MarketDataError) as context:
            parse_news_feed(b"not xml", symbol="INTC")
        self.assertEqual(context.exception.code, "NEWS_INVALID_RESPONSE")


if __name__ == "__main__":
    unittest.main()
