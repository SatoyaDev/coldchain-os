from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    Grade,
    MaturityLevel,
    PredictionMethod,
    PriceSource,
    ProductCategory,
    RoutingDecisionStatus,
    StorageRoute,
    WeatherSource,
    enum_type,
)

if TYPE_CHECKING:
    from app.models.logs import BatchWeightLog
    from app.models.master import ColdStorage, Farmer
    from app.models.order import OrderItemAllocation
    from app.models.trip import TripRecommendation, TripStopCargo


class Batch(Base):
    __tablename__ = "batches"
    __table_args__ = (
        CheckConstraint("weight_kg > 0", name="ck_batches_weight_pos"),
        CheckConstraint("available_kg >= 0", name="ck_batches_available_nonneg"),
        CheckConstraint("available_kg <= weight_kg", name="ck_batches_available_le_weight"),
        CheckConstraint("total_shrinkage_kg >= 0", name="ck_batches_shrinkage_nonneg"),
        CheckConstraint("total_offline_sold_kg >= 0", name="ck_batches_offline_nonneg"),
        CheckConstraint("production_cost_per_kg > 0", name="ck_batches_prod_cost_pos"),
        CheckConstraint("farmer_margin_per_kg > 0", name="ck_batches_farmer_margin_pos"),
        CheckConstraint(
            "floor_price_per_kg = production_cost_per_kg + farmer_margin_per_kg",
            name="ck_batches_floor_eq_cost_plus_margin",
        ),
        CheckConstraint(
            "normal_price_per_kg >= floor_price_per_kg",
            name="ck_batches_normal_ge_floor",
        ),
        CheckConstraint(
            "recommended_price_per_kg >= floor_price_per_kg",
            name="ck_batches_recommended_ge_floor",
        ),
        CheckConstraint(
            "maturity_percent_assumption IS NULL OR maturity_percent_assumption BETWEEN 0 AND 100",
            name="ck_batches_maturity_percent_range",
        ),
    )

    batch_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    farmer_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("farmers.id"),
        nullable=False,
        index=True,
    )
    intake_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    weight_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    available_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    total_shrinkage_kg: Mapped[Decimal] = mapped_column(
        Numeric(10, 2),
        nullable=False,
        default=Decimal("0.00"),
    )
    total_offline_sold_kg: Mapped[Decimal] = mapped_column(
        Numeric(10, 2),
        nullable=False,
        default=Decimal("0.00"),
    )

    grade: Mapped[Grade] = mapped_column(enum_type(Grade, "grade_enum"), nullable=False)
    maturity_level: Mapped[MaturityLevel] = mapped_column(
        enum_type(MaturityLevel, "maturity_level_enum"),
        nullable=False,
    )
    maturity_percent_assumption: Mapped[int | None] = mapped_column(Integer, nullable=True)

    production_cost_per_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    farmer_margin_per_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    floor_price_per_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    upper_bound_price_per_kg: Mapped[int | None] = mapped_column(Integer, nullable=True)
    normal_price_per_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    flash_sale_price_per_kg: Mapped[int | None] = mapped_column(Integer, nullable=True)
    recommended_price_per_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    price_source: Mapped[PriceSource] = mapped_column(
        enum_type(PriceSource, "price_source_enum"),
        nullable=False,
        default=PriceSource.AUTO,
    )
    flash_sale_schedule: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    farmer_price_confirmed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    farmer_price_confirmation_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    estimated_logistics_and_storage_cost_per_kg: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
    )

    storage_route: Mapped[StorageRoute | None] = mapped_column(
        enum_type(StorageRoute, "storage_route_enum"),
        nullable=True,
    )
    routing_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    current_location: Mapped[BatchLocation] = mapped_column(
        enum_type(BatchLocation, "batch_location_enum"),
        nullable=False,
    )
    trip_recommendation_id: Mapped[str | None] = mapped_column(
        String(30),
        ForeignKey("trip_recommendations.recommendation_id"),
        nullable=True,
        index=True,
    )
    category: Mapped[ProductCategory | None] = mapped_column(
        enum_type(ProductCategory, "product_category_enum"),
        nullable=True,
    )
    status: Mapped[BatchStatus] = mapped_column(
        enum_type(BatchStatus, "batch_status_enum"),
        nullable=False,
    )
    routing_decision_status: Mapped[RoutingDecisionStatus] = mapped_column(
        enum_type(RoutingDecisionStatus, "routing_decision_status_enum"),
        nullable=False,
    )
    routing_recommendation: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    routing_decision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    routing_decided_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    export_handover_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    cold_storage_id: Mapped[str | None] = mapped_column(
        String(30),
        ForeignKey("cold_storages.cold_storage_id"),
        nullable=True,
        index=True,
    )
    phase_1_source: Mapped[WeatherSource | None] = mapped_column(
        enum_type(WeatherSource, "weather_source_enum"),
        nullable=True,
    )
    phase_1_ambient_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    phase_1_humidity_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    phase_1_hours_outside: Mapped[float | None] = mapped_column(Float, nullable=True)
    phase_1_estimated_remaining_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    phase_2_hours_in_storage: Mapped[float | None] = mapped_column(Float, nullable=True)
    phase_2_prediction_method: Mapped[PredictionMethod | None] = mapped_column(
        enum_type(PredictionMethod, "prediction_method_enum"),
        nullable=True,
    )
    remaining_shelf_life_hours: Mapped[float | None] = mapped_column(Float, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    farmer: Mapped["Farmer"] = relationship(back_populates="batches")
    cold_storage: Mapped["ColdStorage | None"] = relationship(back_populates="batches")
    trip_recommendation: Mapped["TripRecommendation | None"] = relationship(
        back_populates="batches"
    )
    allocations: Mapped[list["OrderItemAllocation"]] = relationship(
        back_populates="batch",
        passive_deletes=True,
    )
    trip_stop_cargos: Mapped[list["TripStopCargo"]] = relationship(back_populates="batch")
    weight_logs: Mapped[list["BatchWeightLog"]] = relationship(back_populates="batch")
