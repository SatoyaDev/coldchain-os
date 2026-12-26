"""``GET /api/environment`` (kontrak §5.8): cuaca, simulator cold storage, jam simulasi.

Peringatan kapasitas (BR-25) dihitung di ``services/cold_storage.py``.
"""

from sqlalchemy.orm import Session

from app.core import clock
from app.repositories import master as master_repo
from app.schemas.environment import ColdStorageOut, EnvironmentOut, WeatherOut
from app.services.cold_storage import capacity_warning
from app.services.errors import NotFoundError
from app.services.weather import get_weather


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
