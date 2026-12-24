"""Skema data master (kontrak §5.3)."""

from pydantic import BaseModel, ConfigDict

from app.schemas.common import Kg


class VehicleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    vehicle_id: str
    vendor_name: str
    vehicle_type: str
    plate_number: str
    capacity_kg: Kg
    has_thermal_box: bool
    base_fee: int
    per_km_fee: int
    is_available: bool


class DeliveryLocationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    location_id: str
    name: str
    area: str
    location_type: str
    latitude: float
    longitude: float
