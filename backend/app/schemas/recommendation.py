"""Skema ``AiRecommendation`` (kontrak §5.4)."""

from datetime import date
from typing import Annotated, Any

from pydantic import BaseModel, StringConstraints

from app.schemas.common import Kg, WitaDateTime

Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class RejectIn(BaseModel):
    reason: Reason


class GenerateIn(BaseModel):
    trip_date: date | None = None
    batch_ids: list[str] = []
    order_ids: list[str] = []
    vehicle_id: str | None = None
    instruction: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = (
        None
    )
    replace_recommendation_id: str | None = None


class TripVehicleOut(BaseModel):
    vehicle_id: str
    vendor_name: str
    vehicle_type: str
    plate_number: str
    capacity_kg: Kg
    has_thermal_box: bool
    base_fee: int
    per_km_fee: int


class CargoOut(BaseModel):
    cargo_id: int
    cargo_type: str
    batch_id: str
    order_id: str | None
    qty_kg: Kg
    actual_qty_kg: Kg | None


class TripStopOut(BaseModel):
    stop_id: int
    stop_no: int
    leg: str
    stop_type: str
    location_id: str
    location_name: str
    eta: WitaDateTime
    status: str
    loads: list[CargoOut]
    unloads: list[CargoOut]


class MetricsOut(BaseModel):
    total_distance_km: int
    total_cost: int
    cost_per_kg: int
    outbound_load_utilization_percent: int
    return_load_utilization_percent: int
    peak_load_kg: Kg
    savings_vs_separate_trips_percent: int | None


class ToolCallOut(BaseModel):
    step: int
    tool_name: str
    summary: str
    status: str
    duration_ms: int


class RecommendationOut(BaseModel):
    recommendation_id: str
    created_by: str
    trigger: str
    status: str
    trip_date: date
    batch_ids: list[str]
    order_ids: list[str]
    vehicle: TripVehicleOut
    departure_time: WitaDateTime
    estimated_return_time: WitaDateTime
    dispatched_at: WitaDateTime | None
    completed_at: WitaDateTime | None
    stops: list[TripStopOut]
    metrics: MetricsOut
    ai_explanation: str
    warnings: list[str]
    unassigned_items: list[dict[str, Any]]
    is_fallback_mode: bool
    cargo_held: bool
    tool_calls: list[ToolCallOut]
    quick_reject_reasons: list[str]
    discussion_history: list[dict[str, Any]]
