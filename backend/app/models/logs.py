from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import RecordedLocation, ShrinkageReason, ToolCallStatus, enum_type

if TYPE_CHECKING:
    from app.models.batch import Batch
    from app.models.order import Order
    from app.models.trip import TripRecommendation, TripStop, TripStopCargo


class AiToolLog(Base):
    __tablename__ = "ai_tool_logs"
    __table_args__ = (CheckConstraint("duration_ms >= 0", name="ck_ai_tool_logs_duration_nonneg"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trip_recommendation_id: Mapped[str | None] = mapped_column(
        String(30),
        ForeignKey("trip_recommendations.recommendation_id"),
        nullable=True,
        index=True,
    )
    step: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tool_name: Mapped[str] = mapped_column(String(80), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[ToolCallStatus] = mapped_column(
        enum_type(ToolCallStatus, "tool_call_status_enum"),
        nullable=False,
    )
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    trip_recommendation: Mapped["TripRecommendation | None"] = relationship(
        back_populates="tool_logs"
    )


class BatchWeightLog(Base):
    __tablename__ = "batch_weight_logs"
    __table_args__ = (
        CheckConstraint("expected_kg > 0", name="ck_weight_logs_expected_pos"),
        CheckConstraint("actual_kg >= 0", name="ck_weight_logs_actual_nonneg"),
        CheckConstraint("actual_kg <= expected_kg", name="ck_weight_logs_actual_le_expected"),
        CheckConstraint("shrinkage_kg > 0", name="ck_weight_logs_shrinkage_pos"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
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
    trip_stop_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("trip_stops.id"),
        nullable=True,
        index=True,
    )
    trip_stop_cargo_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("trip_stop_cargos.id"),
        nullable=True,
        index=True,
    )
    # Item pesanan yang dipotong; null untuk stok bebas atau susut lintas beberapa item.
    order_item_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("order_items.id", name="fk_batch_weight_logs_order_item_id"),
        nullable=True,
        index=True,
    )
    recorded_location: Mapped[RecordedLocation] = mapped_column(
        enum_type(RecordedLocation, "recorded_location_enum"),
        nullable=False,
    )
    expected_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    actual_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    shrinkage_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    reason: Mapped[ShrinkageReason] = mapped_column(
        enum_type(ShrinkageReason, "shrinkage_reason_enum"),
        nullable=False,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    batch: Mapped["Batch"] = relationship(back_populates="weight_logs")
    order: Mapped["Order | None"] = relationship(back_populates="weight_logs")
    trip_stop: Mapped["TripStop | None"] = relationship(back_populates="weight_logs")
    trip_stop_cargo: Mapped["TripStopCargo | None"] = relationship(back_populates="weight_logs")
