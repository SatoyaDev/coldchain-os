"""Akses data master: armada, lokasi, dan cold storage."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ColdStorage, DeliveryLocation, Vehicle
from app.models.enums import LocationType


def vehicles(db: Session) -> list[Vehicle]:
    return list(db.execute(select(Vehicle).order_by(Vehicle.vehicle_id)).scalars())


def locations(db: Session, location_type: LocationType | None) -> list[DeliveryLocation]:
    query = select(DeliveryLocation).order_by(DeliveryLocation.location_id)
    if location_type is not None:
        query = query.where(DeliveryLocation.location_type == location_type)
    return list(db.execute(query).scalars())


def cold_storage(db: Session) -> ColdStorage | None:
    """MVP hanya punya satu fasilitas cold storage."""
    query = select(ColdStorage).order_by(ColdStorage.cold_storage_id).limit(1)
    return db.execute(query).scalar_one_or_none()
