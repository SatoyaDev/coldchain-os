"""Klien BMKG (S5): parsing, slot terdekat, retry, cache, fallback; tanpa jaringan."""

from datetime import datetime

import httpx
import pytest

from app.core.config import get_settings
from app.services import weather

NOW = datetime.fromisoformat("2026-12-23T04:10:00+08:00")  # = 2026-12-22T20:10Z


def slot(utc: str, temp: float, **extra) -> dict:
    base = {
        "datetime": utc,
        "analysis_date": "2026-12-22T12:00:00",  # posisi asli: di tiap slot
        "t": temp,
        "hu": 90,
        "weather_desc": "Berawan",
        "ws": 4.5,
        "wd": "SE",
        "vs": None,
        "vs_text": None,
    }
    base.update(extra)
    return base


RESPONSE = {
    "data": [
        {
            "cuaca": [
                [slot("2026-12-22T17:00:00Z", 17.0)],
                [slot("2026-12-22T20:00:00Z", 18.0), slot("2026-12-22T23:00:00Z", 19.0)],
            ],
        }
    ]
}


@pytest.fixture
def bmkg(monkeypatch):
    """Ganti transport; kembalikan daftar permintaan dan penentu respons."""
    calls: list[str] = []
    handler = {"fn": lambda request: httpx.Response(200, json=RESPONSE)}

    def _transport(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return handler["fn"](request)

    monkeypatch.setattr(
        weather,
        "_build_client",
        lambda timeout: httpx.Client(
            transport=httpx.MockTransport(_transport), follow_redirects=True, timeout=timeout
        ),
    )
    return calls, handler


def test_picks_nearest_slot_from_2d_array(bmkg) -> None:
    reading = weather.get_weather(NOW)
    assert reading.temperature_c == 18.0 and reading.is_fallback is False
    assert reading.humidity_percent == 90 and reading.condition == "Berawan"
    assert reading.attribution == "BMKG"
    assert reading.wind_speed_kmh == 4.5 and reading.wind_direction == "SE"
    # analysis_date tanpa 'Z' adalah UTC -> 20.00 WITA
    assert reading.last_updated.isoformat() == "2026-12-22T20:00:00+08:00"
    assert weather.last_status() == "ok"


def test_url_comes_from_configuration(bmkg, monkeypatch) -> None:
    calls, _ = bmkg
    weather.get_weather(NOW)
    assert calls == ["https://www.bmkg.go.id/publik/cuaca/51.02.09.2008"]
    weather.clear_cache()
    monkeypatch.setenv("BMKG_URL_TEMPLATE", "https://contoh.test/{adm4}.json")
    get_settings.cache_clear()
    try:
        weather.get_weather(NOW)
    finally:
        get_settings.cache_clear()
    assert calls[-1] == "https://contoh.test/51.02.09.2008.json"


def test_follows_redirect(bmkg) -> None:
    calls, handler = bmkg

    def _redirect(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/publik/cuaca/51.02.09.2008":
            return httpx.Response(301, headers={"location": "https://www.bmkg.go.id/baru"})
        return httpx.Response(200, json=RESPONSE)

    handler["fn"] = _redirect
    assert weather.get_weather(NOW).temperature_c == 18.0
    assert len(calls) == 2


def test_real_client_follows_redirects() -> None:
    import importlib

    source = importlib.util.find_spec("app.services.weather").origin
    with open(source, encoding="utf-8") as handle:
        assert "follow_redirects=True" in handle.read()


def test_cache_avoids_second_request(bmkg) -> None:
    calls, _ = bmkg
    weather.get_weather(NOW)
    later = weather.get_weather(datetime.fromisoformat("2026-12-23T07:00:00+08:00"))
    assert len(calls) == 1 and later.temperature_c == 19.0


def test_timeout_retries_then_fallback_and_is_cached(bmkg) -> None:
    calls, handler = bmkg

    def _timeout(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("lambat", request=request)

    handler["fn"] = _timeout
    reading = weather.get_weather(NOW)
    assert reading.is_fallback and reading.temperature_c == 21.5
    assert reading.last_updated == NOW
    assert len(calls) == 3  # 1 + max_retries
    weather.get_weather(NOW)
    assert len(calls) == 3
    assert weather.last_status() == "fallback"


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(500),
        httpx.Response(200, text="<html>"),
        httpx.Response(200, json={"data": []}),
        httpx.Response(200, json={"data": [{"cuaca": [[{"datetime": "x", "t": None}]]}]}),
    ],
)
def test_bad_responses_fall_back(bmkg, response) -> None:
    _, handler = bmkg
    handler["fn"] = lambda request: response
    assert weather.get_weather(NOW).is_fallback


def test_optional_fields_may_be_null(bmkg) -> None:
    _, handler = bmkg
    data = {"data": [{"cuaca": [[slot("2026-12-22T20:00:00Z", 18.0, ws=None, wd=None)]]}]}
    handler["fn"] = lambda request: httpx.Response(200, json=data)
    reading = weather.get_weather(NOW)
    assert reading.wind_speed_kmh is None and reading.wind_direction is None
    assert reading.is_fallback is False
