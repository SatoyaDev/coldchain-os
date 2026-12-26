from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import (
    CargoAction,
    CargoType,
    LocationType,
    RecommendationCreatedBy,
    RecommendationStatus,
    RecommendationTrigger,
    StopStatus,
    TripLeg,
    enum_type,
)

if TYPE_CHECKING:
    from app.models.batch import Batch
    from app.models.logs import AiToolLog, BatchWeightLog
    from app.models.master import DeliveryLocation, Vehicle
    from app.models.order import Order


class TripRecommendation(Base):
    __tablename__ = "trip_recommendations"
    __table_args__ = (
        CheckConstraint("total_distance_km >= 0", name="ck_trip_rec_distance_nonneg"),
        CheckConstraint("total_cost >= 0", name="ck_trip_rec_cost_nonneg"),
        CheckConstraint("cost_per_kg >= 0", name="ck_trip_rec_cost_per_kg_nonneg"),
        CheckConstraint("peak_load_kg >= 0", name="ck_trip_rec_peak_load_nonneg"),
        CheckConstraint(
            "outbound_load_utilization_percent BETWEEN 0 AND 100",
            name="ck_trip_rec_outbound_util_range",
        ),
        CheckConstraint(
            "return_load_utilization_percent BETWEEN 0 AND 100",
            name="ck_trip_rec_return_util_range",
        ),
        CheckConstraint(
            "savings_vs_separate_trips_percent IS NULL "
            "OR savings_vs_separate_trips_percent BETWEEN 0 AND 100",
            name="ck_trip_rec_savings_range",
        ),
    )

    recommendation_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    created_by: Mapped[RecommendationCreatedBy] = mapped_column(
        enum_type(RecommendationCreatedBy, "rec_created_by_enum"),
        nullable=False,
    )
    trigger: Mapped[RecommendationTrigger] = mapped_column(
        enum_type(RecommendationTrigger, "rec_trigger_enum"),
        nullable=False,
    )
    status: Mapped[RecommendationStatus] = mapped_column(
        enum_type(RecommendationStatus, "rec_status_enum"),
        nullable=False,
    )
    trip_date: Mapped[date] = mapped_column(Date, nullable=False)
    vehicle_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("vehicles.vehicle_id"),
        nullable=False,
        index=True,
    )
    departure_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    estimated_return_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    dispatched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    total_distance_km: Mapped[int] = mapped_column(Integer, nullable=False)
    total_cost: Mapped[int] = mapped_column(Integer, nullable=False)
    cost_per_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    outbound_load_utilization_percent: Mapped[int] = mapped_column(Integer, nullable=False)
    return_load_utilization_percent: Mapped[int] = mapped_column(Integer, nullable=False)
    peak_load_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    savings_vs_separate_trips_percent: Mapped[int | None] = mapped_column(Integer, nullable=True)

    ai_explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    warnings: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    unassigned_items: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    is_fallback_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Ditolak pengelola: muatannya tidak direncanakan otomatis sampai "Susun Ulang".
    holds_cargo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    quick_reject_reasons: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    discussion_history: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    vehicle: Mapped["Vehicle"] = relationship(back_populates="trip_recommendations")
    stops: Mapped[list["TripStop"]] = relationship(
        back_populates="trip_recommendation",
        order_by="TripStop.stop_no",
    )
    tool_logs: Mapped[list["AiToolLog"]] = relationship(back_populates="trip_recommendation")
    batches: Mapped[list["Batch"]] = relationship(back_populates="trip_recommendation")
    orders: Mapped[list["Order"]] = relationship(back_populates="trip_recommendation")


class TripStop(Base):
    __tablename__ = "trip_stops"
    __table_args__ = (
        UniqueConstraint("trip_recommendation_id", "stop_no", name="uq_trip_stops_rec_stop_no"),
        CheckConstraint("stop_no >= 1", name="ck_trip_stops_stop_no_pos"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trip_recommendation_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("trip_recommendations.recommendation_id"),
        nullable=False,
        index=True,
    )
    stop_no: Mapped[int] = mapped_column(Integer, nullable=False)
    leg: Mapped[TripLeg] = mapped_column(enum_type(TripLeg, "trip_stop_leg_enum"), nullable=False)
    stop_type: Mapped[LocationType] = mapped_column(
        enum_type(LocationType, "trip_stop_type_enum"),
        nullable=False,
    )
    location_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("delivery_locations.location_id"),
        nullable=False,
        index=True,
    )
    eta: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[StopStatus] = mapped_column(
        enum_type(StopStatus, "trip_stop_status_enum"),
        nullable=False,
        default=StopStatus.MENUNGGU,
    )

    trip_recommendation: Mapped["TripRecommendation"] = relationship(back_populates="stops")
    location: Mapped["DeliveryLocation"] = relationship(back_populates="trip_stops")
    cargos: Mapped[list["TripStopCargo"]] = relationship(back_populates="trip_stop")
    weight_logs: Mapped[list["BatchWeightLog"]] = relationship(back_populates="trip_stop")


class TripStopCargo(Base):
    __tablename__ = "trip_stop_cargos"
    __table_args__ = (
        CheckConstraint("qty_kg > 0", name="ck_trip_stop_cargos_qty_pos"),
        CheckConstraint(
            "actual_qty_kg IS NULL OR actual_qty_kg >= 0",
            name="ck_trip_stop_cargos_actual_qty_nonneg",
        ),
        CheckConstraint(
            "actual_qty_kg IS NULL OR actual_qty_kg <= qty_kg",
            name="ck_trip_stop_cargos_actual_le_qty",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trip_stop_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("trip_stops.id"),
        nullable=False,
        index=True,
    )
    action: Mapped[CargoAction] = mapped_column(
        enum_type(CargoAction, "cargo_action_enum"),
        nullable=False,
    )
    cargo_type: Mapped[CargoType] = mapped_column(
        enum_type(CargoType, "cargo_type_enum"),
        nullable=False,
    )
    batch_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("batches.batch_id"),
        nullable=False,
        index=True,
    )
    order_id: Mapped[str | None] = mapped_column(
        String(30),
        ForeignKey("orders.order_id"),
        nullable=True,
        index=True,
    )
    qty_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    actual_qty_kg: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)

    trip_stop: Mapped["TripStop"] = relationship(back_populates="cargos")
    batch: Mapped["Batch"] = relationship(back_populates="trip_stop_cargos")
    order: Mapped["Order | None"] = relationship(back_populates="trip_stop_cargos")
    weight_logs: Mapped[list["BatchWeightLog"]] = relationship(back_populates="trip_stop_cargo")
