"""``GET /api/environment`` (kontrak §5.8): cuaca, simulator cold storage, jam simulasi.

Peringatan kapasitas (BR-25): ``persen = (terpakai + dipesan) x 100 / kapasitas``, dengan
"dipesan" = kg yang sudah diputuskan ke cold storage tetapi belum tiba. Muncul bila persen
mencapai ``planning.cold_storage_warning_percent``; "penuh" bila persen mencapai 100.
"""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_config
from app.models import ColdStorage
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.schemas.environment import ColdStorageOut, EnvironmentOut, WeatherOut
from app.services.errors import NotFoundError
from app.services.stock import kg
from app.services.weather import get_weather


def capacity_warning(db: Session, cs: ColdStorage) -> str | None:
    """Teks peringatan kapasitas cold storage, atau ``None`` bila masih di bawah ambang."""
    total = kg(cs.capacity_total_kg)
    taken = kg(cs.capacity_used_kg) + kg(batch_repo.booked_for_cold_storage(db))
    percent = taken * 100 / total
    if percent < load_domain_config().planning.cold_storage_warning_percent:
        return None
    shown = f"{float(percent):.0f}% terpakai atau sudah dipesan"
    if taken >= total:
        return (
            f"Penyimpanan cold storage penuh: {shown}. "
            "Batch baru tidak akan diangkut ke cold storage."
        )
    free = max(total - taken, Decimal("0"))
    return f"Penyimpanan cold storage hampir penuh: {shown} (sisa {float(free):g} kg)."


def read_environment(db: Session) -> EnvironmentOut:
    now = clock.now()
    weather = get_weather(now)
    cs = master_repo.cold_storage(db)
    if cs is None:
        raise NotFoundError("Data cold storage belum tersedia.")
    return EnvironmentOut(
        weather_bmkg=WeatherOut(
            region=weather.region,
            temperature_c=weather.temperature_c,
            humidity_percent=weather.humidity_percent,
            condition=weather.condition,
            is_fallback_static=weather.is_fallback,
            last_updated=weather.last_updated,
            wind_speed_kmh=weather.wind_speed_kmh,
            wind_direction=weather.wind_direction,
            attribution=weather.attribution,
        ),
        cold_storage_simulator=ColdStorageOut(
            partner_name=cs.partner_name,
            current_temp_c=cs.current_temp_c,
            safe_min_temp_c=cs.safe_min_temp_c,
            safe_max_temp_c=cs.safe_max_temp_c,
            capacity_used_kg=cs.capacity_used_kg,
            capacity_total_kg=cs.capacity_total_kg,
        ),
        simulated_now=now,
        capacity_warning=capacity_warning(db, cs),
    )
