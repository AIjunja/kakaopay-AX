"""Public news adapter for the inline stock companion.

The adapter reads Google News's public RSS feed, preserves article links and
timestamps, and never infers whether a headline is good or bad for a stock.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Callable
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen
from xml.etree import ElementTree

from market_service import MarketDataError, normalize_symbol


GOOGLE_NEWS_RSS = "https://news.google.com/rss/search"
USER_AGENT = "OrderPacerPrototype/1.0 (+public-news-demo)"


class NewsDataError(MarketDataError):
    """Compatibility error type for the HTTP layer."""


def _default_fetch(url: str, timeout: float) -> bytes:
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/rss+xml, application/xml"})
    try:
        with urlopen(request, timeout=timeout) as response:
            return response.read()
    except HTTPError as exc:
        raise NewsDataError("NEWS_HTTP_ERROR", f"공개 뉴스 제공처가 HTTP {exc.code}을 반환했어요.") from exc
    except (URLError, TimeoutError) as exc:
        raise NewsDataError("NEWS_UNAVAILABLE", "공개 뉴스 제공처에 연결하지 못했어요.") from exc


def _clean_text(value: str | None, limit: int = 240) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text[:limit]


def _published_iso(value: str | None) -> str | None:
    try:
        parsed = parsedate_to_datetime(str(value or ""))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc).isoformat()
    except (TypeError, ValueError, OverflowError):
        return None


def parse_news_feed(payload: bytes | str, *, symbol: str, limit: int = 6) -> dict[str, Any]:
    try:
        root = ElementTree.fromstring(payload)
    except (ElementTree.ParseError, UnicodeEncodeError) as exc:
        raise NewsDataError("NEWS_INVALID_RESPONSE", "공개 뉴스 응답 형식을 읽지 못했어요.") from exc

    articles: list[dict[str, Any]] = []
    for item in root.findall("./channel/item"):
        link = _clean_text(item.findtext("link"), 500)
        title = _clean_text(item.findtext("title"))
        if not title or not link.startswith("https://"):
            continue
        source_node = item.find("source")
        source = _clean_text(source_node.text if source_node is not None else "") or "출처 미표시"
        if title.endswith(f" - {source}"):
            title = title[: -(len(source) + 3)]
        articles.append(
            {
                "title": title,
                "url": link,
                "publisher": source,
                "publishedAt": _published_iso(item.findtext("pubDate")),
                "status": "PUBLIC_HEADLINE",
            }
        )
        if len(articles) >= max(1, min(limit, 10)):
            break

    return {
        "symbol": symbol,
        "provider": "Google News public RSS",
        "providerNotice": "최근 7일의 제목·출처·시각을 사용합니다. 기사 제목만으로 가격 영향을 확정하지 않습니다.",
        "sourceUrl": "",
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
        "items": articles,
        "articles": articles,
        "count": len(articles),
    }


def fetch_news_snapshot(
    symbol: str,
    name: str = "",
    *,
    timeout: float = 8.0,
    fetcher: Callable[[str, float], bytes] = _default_fetch,
) -> dict[str, Any]:
    normalized = normalize_symbol(symbol)
    query_name = _clean_text(name, 80) or normalized
    url = f"{GOOGLE_NEWS_RSS}?q={quote(f'{query_name} when:7d')}&hl=ko&gl=KR&ceid=KR%3Ako"
    result = parse_news_feed(fetcher(url, timeout), symbol=normalized)
    result["queryName"] = query_name
    result["sourceUrl"] = url
    return result
