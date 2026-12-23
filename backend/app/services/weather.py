"""Klien cuaca BMKG dengan timeout, retry, cache, dan fallback statis (BR-06, AGENTS §5).

Respons: ``data[0]["cuaca"]`` adalah ``list[list[dict]]`` (per hari) yang diratakan, lalu
dipilih slot dengan ``|datetime - sekarang|`` terkecil. ``datetime`` bersufiks ``Z`` (UTC);
``analysis_date`` (ada di tiap slot) juga UTC tetapi tanpa sufiks. Timeout dan jumlah retry dari YAML
``external_services.bmkg``. Data BMKG hanya berubah 2x sehari (batas 60 req/menit/IP),
jadi hasil di-cache; kegagalan di-cache sebentar agar setiap request tidak menunggu timeout.

Keterbatasan: jam simulasi di luar rentang prakiraan memilih slot paling tepi.
Atribusi "BMKG" hanya dicantumkan bila datanya benar dari BMKG.
"""

import logging
import time
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx

from app.core.clock import to_wita
from app.core.config import get_settings
from app.core.params import load_domain_params

logger = logging.getLogger(__name__)

ATTRIBUTION = "BMKG"
_FAILURE_TTL_SECONDS = 60.0


@dataclass(frozen=True)
class WeatherReading:
    region: str
    temperature_c: float
    humidity_percent: float
    condition: str
    is_fallback: bool
    last_updated: datetime
    wind_speed_kmh: float | None = None
    wind_direction: str | None = None
    attribution: str | None = None


@dataclass(frozen=True)
class _Forecast:
    slots: list[tuple[datetime, dict]]
    analysis_date: datetime | None


# (waktu monotonic kedaluwarsa, prakiraan atau None bila gagal)
_cache: tuple[float, _Forecast | None] | None = None
_last_status = "fallback"


def clear_cache() -> None:
    """Membuang cache dan status (dipakai demo/reset dan tes)."""
    global _cache, _last_status
    _cache = None
    _last_status = "fallback"


def last_status() -> str:
    """``ok`` atau ``fallback`` dari percobaan terakhir; dipakai /api/health tanpa jaringan."""
    return _last_status


def _build_client(timeout: float) -> httpx.Client:
    return httpx.Client(timeout=timeout, follow_redirects=True)


def _parse_utc(raw: str) -> datetime:
    value = datetime.fromisoformat(raw)
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _parse(payload: dict) -> _Forecast:
    entry = payload["data"][0]
    slots = [
        (_parse_utc(slot["datetime"]), slot)
        for day in entry["cuaca"]
        for slot in day
        if slot.get("datetime") and slot.get("t") is not None and slot.get("hu") is not None
    ]
    if not slots:
        raise ValueError("Respons BMKG tidak memuat slot cuaca.")
    analysis = slots[0][1].get("analysis_date")
    return _Forecast(slots, _parse_utc(analysis) if analysis else None)


def _fetch() -> _Forecast | None:
    params = load_domain_params()
    limits = params["external_services"]["bmkg"]
    adm4 = params["bmkg_fallback"]["adm4_code"]["value"]
    url = get_settings().bmkg_url_template.format(adm4=adm4)
    with _build_client(float(limits["timeout_seconds"])) as client:
        for attempt in range(1 + int(limits["max_retries"])):
            try:
                response = client.get(url)
                response.raise_for_status()
                return _parse(response.json())
            except httpx.HTTPError as exc:
                logger.warning("BMKG gagal (percobaan %s): %s", attempt + 1, exc)
            except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
                logger.warning("Respons BMKG tidak dikenali: %s", exc)
                break
    return None


def get_weather(now: datetime) -> WeatherReading:
    """Cuaca terdekat dengan ``now``; fallback YAML bila BMKG tidak tersedia."""
    global _cache, _last_status
    if _cache is None or time.monotonic() >= _cache[0]:
        forecast = _fetch()
        ttl = get_settings().bmkg_cache_ttl_seconds if forecast else _FAILURE_TTL_SECONDS
        _cache = (time.monotonic() + ttl, forecast)
    forecast = _cache[1]
    fallback = load_domain_params()["bmkg_fallback"]
    if forecast is None:
        _last_status = "fallback"
        return WeatherReading(
            region=fallback["region"],
            temperature_c=float(fallback["temperature_c"]["value"]),
            humidity_percent=float(fallback["humidity_percent"]["value"]),
            condition=fallback["condition"]["value"],
            is_fallback=True,
            last_updated=to_wita(now),
        )
    _last_status = "ok"
    _, slot = min(forecast.slots, key=lambda pair: abs(pair[0] - to_wita(now)))
    wind = slot.get("ws")
    return WeatherReading(
        region=fallback["region"],
        temperature_c=float(slot["t"]),
        humidity_percent=float(slot["hu"]),
        condition=slot.get("weather_desc") or "Tidak diketahui",
        is_fallback=False,
        last_updated=to_wita(forecast.analysis_date or now),
        wind_speed_kmh=float(wind) if wind is not None else None,
        wind_direction=slot.get("wd"),
        attribution=ATTRIBUTION,
    )
