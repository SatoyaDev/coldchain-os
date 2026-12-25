"""Skema ``Environment`` dan simulasi (kontrak §5.8, §6.1)."""

from pydantic import BaseModel

from app.schemas.common import Kg, WitaDateTime


class WeatherOut(BaseModel):
    region: str
    temperature_c: float
    humidity_percent: float
    condition: str
    is_fallback_static: bool
    last_updated: WitaDateTime
    wind_speed_kmh: float | None
    wind_direction: str | None
    attribution: str | None


class ColdStorageOut(BaseModel):
    partner_name: str
    current_temp_c: float
    safe_min_temp_c: float
    safe_max_temp_c: float
    capacity_used_kg: Kg
    capacity_total_kg: Kg


class EnvironmentOut(BaseModel):
    weather_bmkg: WeatherOut
    cold_storage_simulator: ColdStorageOut
    simulated_now: WitaDateTime
    capacity_warning: str | None


class TemperatureIn(BaseModel):
    storage_temp_c: float


class AdvanceTimeIn(BaseModel):
    hours: float


class DemoResetOut(BaseModel):
    status: str
    message: str
