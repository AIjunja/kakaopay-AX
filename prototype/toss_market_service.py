"""Optional Toss Securities Open API market-data adapter.

Credentials are read by the server from environment variables and are never
sent to the browser. This module only uses public-to-all-users market-data
endpoints; account and order endpoints are deliberately out of scope.
"""

from __future__ import annotations

import json
import math
import statistics
import time
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from market_service import MarketDataError, normalize_symbol


BASE_URL = "https://openapi.tossinvest.com"
DOCS_URL = "https://developers.tossinvest.com/docs"
USER_AGENT = "OrderPacerPrototype/1.0 (+toss-openapi-market-data)"


def normalize_toss_symbol(value: str) -> str:
    symbol = normalize_symbol(value)
    for suffix in (".KS", ".KQ"):
        if symbol.endswith(suffix):
            return symbol[: -len(suffix)]
    return symbol


def _request_json(request: Request, timeout: float) -> dict[str, Any]:
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        if exc.code == 401:
            raise MarketDataError("TOSS_AUTH_FAILED", "토스증권 Open API 인증을 확인해 주세요.", http_status=503) from exc
        if exc.code == 403:
            raise MarketDataError("TOSS_IP_NOT_ALLOWED", "토스증권 Open API 허용 IP를 확인해 주세요.", http_status=503) from exc
        if exc.code == 429:
            raise MarketDataError("TOSS_RATE_LIMIT", "토스증권 Open API 호출 한도를 잠시 넘었어요.", http_status=503) from exc
        raise MarketDataError("TOSS_HTTP_ERROR", f"토스증권 Open API가 HTTP {exc.code}을 반환했어요.") from exc
    except (URLError, TimeoutError) as exc:
        raise MarketDataError("TOSS_UNAVAILABLE", "토스증권 Open API에 연결하지 못했어요.") from exc
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise MarketDataError("TOSS_INVALID_RESPONSE", "토스증권 Open API 응답을 읽지 못했어요.") from exc


def issue_token(client_id: str, client_secret: str, *, timeout: float = 8.0) -> tuple[str, int]:
    if not client_id or not client_secret:
        raise MarketDataError("TOSS_NOT_CONFIGURED", "토스증권 Open API 환경변수가 설정되지 않았어요.", http_status=503)
    body = urlencode({"grant_type": "client_credentials", "client_id": client_id, "client_secret": client_secret}).encode("utf-8")
    request = Request(
        f"{BASE_URL}/oauth2/token",
        data=body,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT},
    )
    payload = _request_json(request, timeout)
    token = str(payload.get("access_token") or "")
    if not token:
        raise MarketDataError("TOSS_AUTH_FAILED", "토스증권 Open API 토큰을 받지 못했어요.", http_status=503)
    return token, int(payload.get("expires_in") or 3600)


def fetch_endpoint(path: str, params: dict[str, Any], token: str, *, timeout: float = 8.0) -> dict[str, Any]:
    query = urlencode(params)
    request = Request(
        f"{BASE_URL}{path}?{query}",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json", "User-Agent": USER_AGENT},
    )
    return _request_json(request, timeout)


def _number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _epoch_ms(value: str | None) -> int | None:
    try:
        return int(datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp() * 1000)
    except (TypeError, ValueError, OverflowError):
        return None


def _sorted_candles(payload: dict[str, Any]) -> list[dict[str, Any]]:
    candles = ((payload.get("result") or {}).get("candles") or [])
    return sorted((item for item in candles if isinstance(item, dict)), key=lambda item: str(item.get("timestamp") or ""))


def parse_toss_snapshot(
    *,
    requested_symbol: str,
    prices_payload: dict[str, Any],
    minute_payload: dict[str, Any],
    daily_payload: dict[str, Any],
    now: float | None = None,
) -> dict[str, Any]:
    prices = prices_payload.get("result") or []
    if not prices:
        raise MarketDataError("EMPTY_MARKET_DATA", "토스증권 Open API에 현재가가 아직 없어요.", http_status=404)
    price_row = prices[0]
    price = _number(price_row.get("lastPrice"))
    if price is None:
        raise MarketDataError("EMPTY_MARKET_DATA", "토스증권 Open API 현재가를 읽지 못했어요.", http_status=404)

    minute = _sorted_candles(minute_payload)
    daily = _sorted_candles(daily_payload)
    series_source = minute or daily
    series = [
        {"t": timestamp, "v": close}
        for row in series_source
        if (timestamp := _epoch_ms(row.get("timestamp"))) is not None
        and (close := _number(row.get("closePrice"))) is not None
    ]
    if len(series) < 2:
        raise MarketDataError("EMPTY_MARKET_DATA", "토스증권 Open API 차트 포인트가 부족해요.", http_status=404)

    today_key = str(price_row.get("timestamp") or "")[:10]
    previous_rows = [row for row in daily if str(row.get("timestamp") or "")[:10] < today_key]
    previous_close = _number(previous_rows[-1].get("closePrice")) if previous_rows else None
    change = price - previous_close if previous_close not in (None, 0) else None
    change_pct = (change / previous_close * 100) if change is not None and previous_close else None

    recent_daily = daily[-5:] or series_source[-5:]
    highs = [_number(row.get("highPrice")) for row in recent_daily]
    lows = [_number(row.get("lowPrice")) for row in recent_daily]
    highs = [value for value in highs if value is not None]
    lows = [value for value in lows if value is not None]
    five_high = max(highs) if highs else max(point["v"] for point in series)
    five_low = min(lows) if lows else min(point["v"] for point in series)
    range_position = ((price - five_low) / (five_high - five_low) * 100) if five_high != five_low else 50.0

    session_highs = [_number(row.get("highPrice")) for row in minute]
    session_lows = [_number(row.get("lowPrice")) for row in minute]
    session_highs = [value for value in session_highs if value is not None]
    session_lows = [value for value in session_lows if value is not None]
    returns = []
    for previous, current in zip(series, series[1:]):
        if previous["v"]:
            returns.append((current["v"] / previous["v"] - 1) * 100)

    timestamp_text = str(price_row.get("timestamp") or daily[-1].get("timestamp") if daily else "")
    timestamp_ms = _epoch_ms(timestamp_text) or series[-1]["t"]
    current_time = time.time() if now is None else now
    age_seconds = max(0, int(current_time - timestamp_ms / 1000))
    freshness = "RECENT" if age_seconds <= 20 * 60 else "DELAYED_OR_CLOSED"
    currency = str(price_row.get("currency") or (daily[-1].get("currency") if daily else ""))

    return {
        "symbol": str(price_row.get("symbol") or requested_symbol),
        "provider": "Toss Securities Open API",
        "providerNotice": "OAuth 기반 공식 시세 API입니다. 실제 주문 직전 호가·시장 상태는 주문 화면에서 다시 확인하세요.",
        "sourceUrl": DOCS_URL,
        "market": {
            "price": round(price, 4),
            "previousClose": round(previous_close, 4) if previous_close is not None else None,
            "change": round(change, 4) if change is not None else None,
            "changePct": round(change_pct, 4) if change_pct is not None else None,
            "currency": currency,
            "exchange": "TOSS_OPEN_API",
            "instrumentType": "EQUITY",
            "timezone": "Asia/Seoul",
            "asOf": datetime.fromtimestamp(timestamp_ms / 1000, tz=timezone.utc).isoformat(),
            "ageSeconds": age_seconds,
            "freshness": freshness,
        },
        "derived": {
            "sessionHigh": round(max(session_highs), 4) if session_highs else None,
            "sessionLow": round(min(session_lows), 4) if session_lows else None,
            "fiveDayHigh": round(five_high, 4),
            "fiveDayLow": round(five_low, 4),
            "fiveDayChangePct": None,
            "rangePositionPct": round(range_position, 2),
            "recentBarVolatilityPct": round(statistics.pstdev(returns[-40:]), 4) if len(returns) >= 2 else None,
            "pointCount": len(series),
        },
        "series": series[-120:],
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
    }


def fetch_toss_market_snapshot(symbol: str, *, client_id: str, client_secret: str, timeout: float = 8.0) -> dict[str, Any]:
    normalized = normalize_toss_symbol(symbol)
    token, _ = issue_token(client_id, client_secret, timeout=timeout)
    prices = fetch_endpoint("/api/v1/prices", {"symbols": normalized}, token, timeout=timeout)
    minute = fetch_endpoint("/api/v1/candles", {"symbol": normalized, "interval": "1m", "count": 120, "adjusted": "true"}, token, timeout=timeout)
    daily = fetch_endpoint("/api/v1/candles", {"symbol": normalized, "interval": "1d", "count": 6, "adjusted": "true"}, token, timeout=timeout)
    return parse_toss_snapshot(requested_symbol=normalized, prices_payload=prices, minute_payload=minute, daily_payload=daily)
