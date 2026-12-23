"""Data master (kontrak §6.1)."""

from fastapi import APIRouter

from app.api.deps import Db
from app.models.enums import LocationType
from app.repositories import master as master_repo
from app.schemas.master import DeliveryLocationOut, VehicleOut

router = APIRouter(tags=["master"])


@router.get("/vehicles", response_model=list[VehicleOut])
def get_vehicles(db: Db):
    return master_repo.vehicles(db)


@router.get("/delivery-locations", response_model=list[DeliveryLocationOut])
def get_delivery_locations(db: Db, location_type: LocationType | None = None):
    return master_repo.locations(db, location_type)
