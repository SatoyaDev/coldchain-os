"""Klien BMKG (S5): parsing, slot terdekat, retry, cache, fallback; tanpa jaringan."""

import json
import threading
import time
from datetime import datetime

import httpx
import pytest

from app.core.config import get_settings
from app.services import weather

NOW = datetime.fromisoformat("2026-12-23T04:10:00+08:00")  # = 2026-12-22T20:10Z


# Diambil saat impor, sebelum fixture menggantinya.
_REAL_BUILD_CLIENT = weather._build_client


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
    with _REAL_BUILD_CLIENT(5.0) as client:
        assert client.follow_redirects is True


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


@pytest.mark.parametrize(
    ("now", "expected"),
    [
        ("2026-12-23T10:00:00+08:00", 19.0),  # tepat 3 jam sesudah slot 23.00Z
        ("2026-12-23T10:01:00+08:00", None),
        ("2026-12-19T12:00:00+08:00", None),  # jam simulasi jauh sebelum prakiraan
    ],
)
def test_slot_farther_than_three_hours_uses_fallback(bmkg, now, expected) -> None:
    reading = weather.get_weather(datetime.fromisoformat(now))
    if expected is None:
        assert reading.is_fallback and reading.attribution is None
        assert weather.last_status() == "fallback"
    else:
        assert reading.temperature_c == expected and not reading.is_fallback


@pytest.mark.parametrize("bad", ["panas", float("nan"), float("inf"), True])
def test_non_numeric_slot_values_are_skipped(bmkg, bad) -> None:
    _, handler = bmkg
    good = slot("2026-12-22T23:00:00Z", 19.0, ws="kencang")
    data = {"data": [{"cuaca": [[slot("2026-12-22T20:00:00Z", bad), good]]}]}
    handler["fn"] = lambda request: httpx.Response(
        200, content=json.dumps(data), headers={"content-type": "application/json"}
    )
    reading = weather.get_weather(NOW)
    assert reading.temperature_c == 19.0 and reading.wind_speed_kmh is None


def test_only_non_numeric_values_fall_back(bmkg) -> None:
    _, handler = bmkg
    data = {"data": [{"cuaca": [[slot("2026-12-22T20:00:00Z", "panas")]]}]}
    handler["fn"] = lambda request: httpx.Response(200, json=data)
    assert weather.get_weather(NOW).is_fallback


def test_slow_fetch_does_not_block_other_requests(bmkg) -> None:
    """S3.3-02: hanya satu pemanggil yang menunggu jaringan; yang lain langsung dilayani."""
    calls, handler = bmkg
    started, release = threading.Event(), threading.Event()

    def _slow(request: httpx.Request) -> httpx.Response:
        started.set()
        release.wait(timeout=5)
        return httpx.Response(200, json=RESPONSE)

    handler["fn"] = _slow
    first = threading.Thread(target=weather.get_weather, args=(NOW,))
    first.start()
    try:
        assert started.wait(timeout=5)
        began = time.monotonic()
        other = weather.get_weather(NOW)
        assert time.monotonic() - began < 1.0
        assert other.is_fallback and len(calls) == 1
    finally:
        release.set()
        first.join(timeout=5)
    assert weather.get_weather(NOW).temperature_c == 18.0 and len(calls) == 1


@pytest.mark.parametrize(
    "template",
    ["https://contoh.test/{kode}", "https://contoh.test/{", "https://contoh.test:abc/{adm4}"],
)
def test_broken_url_template_falls_back(bmkg, monkeypatch, template: str) -> None:
    monkeypatch.setenv("BMKG_URL_TEMPLATE", template)
    get_settings.cache_clear()
    try:
        assert weather.get_weather(NOW).is_fallback
    finally:
        get_settings.cache_clear()


def test_cache_cleared_while_checking_expiry(bmkg, monkeypatch) -> None:
    """``demo/reset`` di thread lain bisa mengosongkan cache di tengah pengecekan."""
    weather.get_weather(NOW)
    real = time.monotonic

    def _clear_then_read() -> float:
        weather.clear_cache()
        return real()

    monkeypatch.setattr(weather.time, "monotonic", _clear_then_read)
    assert weather._expired() is False
