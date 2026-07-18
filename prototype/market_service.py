"""Public market-data adapter for the Order Pacer prototype.

The adapter intentionally exposes provenance and freshness with every response.
It never turns price movement into a buy/sell recommendation.
"""

from __future__ import annotations

import json
import math
import re
import statistics
import time
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
SYMBOL_PATTERN = re.compile(r"^[A-Z0-9.^=\-]{1,20}$")
USER_AGENT = "OrderPacerPrototype/1.0 (+public-market-data-demo)"


class MarketDataError(RuntimeError):
    """A safe, user-presentable market data failure."""

    def __init__(self, code: str, message: str, *, http_status: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status


def normalize_symbol(value: str) -> str:
    symbol = str(value or "").strip().upper()
    if not SYMBOL_PATTERN.fullmatch(symbol):
        raise MarketDataError(
            "INVALID_SYMBOL",
            "종목 코드는 영문 대문자·숫자와 . ^ = - 기호만 사용할 수 있어요.",
            http_status=400,
        )
    return symbol


def _default_fetch(url: str, timeout: float) -> dict[str, Any]:
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        if exc.code == 404:
            raise MarketDataError("SYMBOL_NOT_FOUND", "종목 코드를 찾지 못했어요.", http_status=404) from exc
        if exc.code == 429:
            raise MarketDataError("UPSTREAM_RATE_LIMIT", "공개 시세 제공처의 호출 한도를 잠시 넘었어요.", http_status=503) from exc
        raise MarketDataError("UPSTREAM_HTTP_ERROR", f"공개 시세 제공처가 HTTP {exc.code}을 반환했어요.") from exc
    except (URLError, TimeoutError) as exc:
        raise MarketDataError("UPSTREAM_UNAVAILABLE", "공개 시세 제공처에 연결하지 못했어요.") from exc
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise MarketDataError("UPSTREAM_INVALID_RESPONSE", "공개 시세 응답 형식을 읽지 못했어요.") from exc


def _finite(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _round(value: float | None, digits: int = 4) -> float | None:
    return None if value is None else round(value, digits)


def _iso_from_epoch(timestamp: int | float, timezone_name: str) -> str:
    try:
        tz = ZoneInfo(timezone_name)
    except (KeyError, ValueError):
        tz = timezone.utc
    return datetime.fromtimestamp(float(timestamp), tz=tz).isoformat()


def parse_chart_payload(payload: dict[str, Any], *, now: float | None = None) -> dict[str, Any]:
    chart = payload.get("chart") or {}
    error = chart.get("error")
    if error:
        description = error.get("description") if isinstance(error, dict) else str(error)
        raise MarketDataError("SYMBOL_NOT_FOUND", description or "종목 데이터를 찾지 못했어요.", http_status=404)

    results = chart.get("result") or []
    if not results:
        raise MarketDataError("EMPTY_MARKET_DATA", "표시할 시세 데이터가 아직 없어요.", http_status=404)

    result = results[0]
    meta = result.get("meta") or {}
    timestamps = result.get("timestamp") or []
    quotes = (((result.get("indicators") or {}).get("quote") or [{}])[0])
    closes = quotes.get("close") or []
    highs = quotes.get("high") or []
    lows = quotes.get("low") or []
    volumes = quotes.get("volume") or []

    points: list[dict[str, Any]] = []
    for index, raw_timestamp in enumerate(timestamps):
        close = _finite(closes[index] if index < len(closes) else None)
        if close is None:
            continue
        points.append(
            {
                "timestamp": int(raw_timestamp),
                "close": close,
                "high": _finite(highs[index] if index < len(highs) else None),
                "low": _finite(lows[index] if index < len(lows) else None),
                "volume": _finite(volumes[index] if index < len(volumes) else None),
            }
        )

    if not points:
        raise MarketDataError("EMPTY_MARKET_DATA", "유효한 가격 포인트가 아직 없어요.", http_status=404)

    timezone_name = str(meta.get("exchangeTimezoneName") or "UTC")
    latest_timestamp = int(meta.get("regularMarketTime") or points[-1]["timestamp"])
    latest_price = _finite(meta.get("regularMarketPrice")) or points[-1]["close"]
    previous_close = _finite(meta.get("chartPreviousClose")) or _finite(meta.get("previousClose"))
    change = latest_price - previous_close if previous_close not in (None, 0) else None
    change_pct = (change / previous_close * 100) if change is not None and previous_close else None

    valid_highs = [point["high"] for point in points if point["high"] is not None]
    valid_lows = [point["low"] for point in points if point["low"] is not None]
    five_day_high = max(valid_highs) if valid_highs else max(point["close"] for point in points)
    five_day_low = min(valid_lows) if valid_lows else min(point["close"] for point in points)
    five_day_change_pct = (
        (latest_price / points[0]["close"] - 1) * 100 if points[0]["close"] else None
    )
    range_position = (
        (latest_price - five_day_low) / (five_day_high - five_day_low) * 100
        if five_day_high != five_day_low
        else 50.0
    )

    returns = []
    for previous, current in zip(points, points[1:]):
        if previous["close"]:
            returns.append((current["close"] / previous["close"] - 1) * 100)
    recent_volatility = statistics.pstdev(returns[-40:]) if len(returns) >= 2 else None

    latest_local_date = _iso_from_epoch(points[-1]["timestamp"], timezone_name)[:10]
    session_points = [
        point for point in points if _iso_from_epoch(point["timestamp"], timezone_name)[:10] == latest_local_date
    ]
    session_highs = [point["high"] for point in session_points if point["high"] is not None]
    session_lows = [point["low"] for point in session_points if point["low"] is not None]

    current_time = time.time() if now is None else now
    age_seconds = max(0, int(current_time - latest_timestamp))
    freshness = "RECENT" if age_seconds <= 20 * 60 else "DELAYED_OR_CLOSED"

    series = [
        {"t": point["timestamp"] * 1000, "v": _round(point["close"], 4)}
        for point in points[-96:]
    ]

    return {
        "symbol": str(meta.get("symbol") or ""),
        "provider": "Yahoo Finance public chart",
        "providerNotice": "공개 데이터는 지연·오류·정정될 수 있으며 주문 화면의 정보와 다를 수 있습니다.",
        "sourceUrl": f"https://finance.yahoo.com/quote/{quote(str(meta.get('symbol') or ''))}",
        "market": {
            "price": _round(latest_price, 4),
            "previousClose": _round(previous_close, 4),
            "change": _round(change, 4),
            "changePct": _round(change_pct, 4),
            "currency": str(meta.get("currency") or ""),
            "exchange": str(meta.get("exchangeName") or ""),
            "instrumentType": str(meta.get("instrumentType") or ""),
            "timezone": timezone_name,
            "asOf": _iso_from_epoch(latest_timestamp, timezone_name),
            "ageSeconds": age_seconds,
            "freshness": freshness,
        },
        "derived": {
            "sessionHigh": _round(max(session_highs) if session_highs else None, 4),
            "sessionLow": _round(min(session_lows) if session_lows else None, 4),
            "fiveDayHigh": _round(five_day_high, 4),
            "fiveDayLow": _round(five_day_low, 4),
            "fiveDayChangePct": _round(five_day_change_pct, 4),
            "rangePositionPct": _round(range_position, 2),
            "recentBarVolatilityPct": _round(recent_volatility, 4),
            "pointCount": len(points),
        },
        "series": series,
    }


def fetch_market_snapshot(
    symbol: str,
    *,
    timeout: float = 8.0,
    fetcher: Callable[[str, float], dict[str, Any]] = _default_fetch,
    now: float | None = None,
) -> dict[str, Any]:
    normalized = normalize_symbol(symbol)
    url = f"{YAHOO_CHART.format(symbol=quote(normalized))}?range=5d&interval=15m&includePrePost=false&events=div%2Csplits"
    payload = fetcher(url, timeout)
    parsed = parse_chart_payload(payload, now=now)
    parsed["symbol"] = parsed["symbol"] or normalized
    parsed["fetchedAt"] = datetime.now(timezone.utc).isoformat()
    return parsed

