from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import BuyerType, LocationType, enum_type

if TYPE_CHECKING:
    from app.models.batch import Batch
    from app.models.order import Order
    from app.models.trip import TripRecommendation, TripStop


class Farmer(Base):
    __tablename__ = "farmers"
    __table_args__ = (UniqueConstraint("name", "phone", name="uq_farmers_name_phone"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    batches: Mapped[list["Batch"]] = relationship(back_populates="farmer")


class DeliveryLocation(Base):
    __tablename__ = "delivery_locations"

    location_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    area: Mapped[str] = mapped_column(String(60), nullable=False)
    location_type: Mapped[LocationType] = mapped_column(
        enum_type(LocationType, "location_type_enum"),
        nullable=False,
    )
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)

    cold_storages: Mapped[list["ColdStorage"]] = relationship(back_populates="location")
    buyers: Mapped[list["Buyer"]] = relationship(back_populates="default_location")
    orders: Mapped[list["Order"]] = relationship(back_populates="delivery_location")
    trip_stops: Mapped[list["TripStop"]] = relationship(back_populates="location")


class Buyer(Base):
    __tablename__ = "buyers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False, unique=True)
    buyer_type: Mapped[BuyerType] = mapped_column(
        enum_type(BuyerType, "buyer_type_enum"),
        nullable=False,
    )
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    default_location_id: Mapped[str | None] = mapped_column(
        String(30),
        ForeignKey("delivery_locations.location_id"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    default_location: Mapped["DeliveryLocation | None"] = relationship(back_populates="buyers")
    orders: Mapped[list["Order"]] = relationship(back_populates="buyer")


class ColdStorage(Base):
    __tablename__ = "cold_storages"
    __table_args__ = (
        CheckConstraint("capacity_total_kg > 0", name="ck_cold_storages_cap_total_pos"),
        CheckConstraint("capacity_used_kg >= 0", name="ck_cold_storages_cap_used_nonneg"),
        CheckConstraint(
            "capacity_used_kg <= capacity_total_kg",
            name="ck_cold_storages_cap_used_le_total",
        ),
        CheckConstraint(
            "safe_min_temp_c <= safe_max_temp_c",
            name="ck_cold_storages_temp_range",
        ),
    )

    cold_storage_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    location_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("delivery_locations.location_id"),
        nullable=False,
        index=True,
    )
    partner_name: Mapped[str] = mapped_column(String(120), nullable=False)
    current_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    safe_min_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    safe_max_temp_c: Mapped[float] = mapped_column(Float, nullable=False)
    capacity_total_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    capacity_used_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)

    location: Mapped["DeliveryLocation"] = relationship(back_populates="cold_storages")
    batches: Mapped[list["Batch"]] = relationship(back_populates="cold_storage")


class Vehicle(Base):
    __tablename__ = "vehicles"
    __table_args__ = (
        CheckConstraint("capacity_kg > 0", name="ck_vehicles_capacity_pos"),
        CheckConstraint("base_fee >= 0", name="ck_vehicles_base_fee_nonneg"),
        CheckConstraint("per_km_fee >= 0", name="ck_vehicles_per_km_fee_nonneg"),
    )

    vehicle_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    vendor_name: Mapped[str] = mapped_column(String(120), nullable=False)
    vehicle_type: Mapped[str] = mapped_column(String(80), nullable=False)
    plate_number: Mapped[str] = mapped_column(String(30), nullable=False, unique=True)
    capacity_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    has_thermal_box: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    base_fee: Mapped[int] = mapped_column(Integer, nullable=False)
    per_km_fee: Mapped[int] = mapped_column(Integer, nullable=False)
    is_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    trip_recommendations: Mapped[list["TripRecommendation"]] = relationship(
        back_populates="vehicle"
    )
