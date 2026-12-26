"""Skema ``OperationTask`` (kontrak §5.7; BR-15, BR-19)."""

from datetime import date

from pydantic import BaseModel

from app.schemas.common import Kg, WitaDateTime


class BatchItemOut(BaseModel):
    batch_id: str
    trip_stop_id: int
    trip_stop_cargo_id: int
    grade: str
    current_location: str
    location_detail: str
    expected_kg: Kg
    actual_kg: Kg | None
    is_reweighed: bool


class OperationTaskOut(BaseModel):
    trip_recommendation_id: str
    trip_status: str
    trip_date: date
    vehicle_id: str
    vehicle_plate_number: str
    order_id: str
    delivery_status: str
    delivery_leg: str | None
    recipient_name: str
    recipient_phone: str
    destination_name: str
    destination_area: str
    eta: WitaDateTime
    arrived_at: WitaDateTime | None
    received_at: WitaDateTime | None
    batch_items: list[BatchItemOut]
