from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import (
    CategoryCode,
    DeliveryStatus,
    OrderType,
    PaymentStatus,
    TripLeg,
    enum_type,
)

if TYPE_CHECKING:
    from app.models.batch import Batch
    from app.models.logs import BatchWeightLog
    from app.models.master import Buyer, DeliveryLocation
    from app.models.trip import TripRecommendation, TripStopCargo


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (CheckConstraint("total_amount >= 0", name="ck_orders_total_nonneg"),)

    order_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    buyer_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("buyers.id"),
        nullable=False,
        index=True,
    )
    order_type: Mapped[OrderType] = mapped_column(
        enum_type(OrderType, "order_type_enum"),
        nullable=False,
    )
    payment_status: Mapped[PaymentStatus] = mapped_column(
        enum_type(PaymentStatus, "payment_status_enum"),
        nullable=False,
    )
    recipient_name: Mapped[str] = mapped_column(String(120), nullable=False)
    recipient_phone: Mapped[str] = mapped_column(String(30), nullable=False)
    delivery_location_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("delivery_locations.location_id"),
        nullable=False,
        index=True,
    )
    requested_delivery_date: Mapped[date] = mapped_column(Date, nullable=False)
    delivery_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    total_amount: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    delivery_status: Mapped[DeliveryStatus] = mapped_column(
        enum_type(DeliveryStatus, "delivery_status_enum"),
        nullable=False,
    )
    delivery_leg: Mapped[TripLeg | None] = mapped_column(
        enum_type(TripLeg, "order_delivery_leg_enum"),
        nullable=True,
    )
    trip_recommendation_id: Mapped[str | None] = mapped_column(
        String(30),
        ForeignKey("trip_recommendations.recommendation_id"),
        nullable=True,
        index=True,
    )
    ready_to_ship_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    dispatched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    arrived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    receipt_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancel_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    negotiation_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    whatsapp_draft_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    buyer: Mapped["Buyer"] = relationship(back_populates="orders")
    delivery_location: Mapped["DeliveryLocation"] = relationship(back_populates="orders")
    trip_recommendation: Mapped["TripRecommendation | None"] = relationship(back_populates="orders")
    items: Mapped[list["OrderItem"]] = relationship(back_populates="order")
    trip_stop_cargos: Mapped[list["TripStopCargo"]] = relationship(back_populates="order")
    weight_logs: Mapped[list["BatchWeightLog"]] = relationship(back_populates="order")


class OrderItem(Base):
    __tablename__ = "order_items"
    __table_args__ = (
        UniqueConstraint("order_id", "product_id", name="uq_order_items_order_product"),
        CheckConstraint("qty_kg > 0", name="ck_order_items_qty_pos"),
        CheckConstraint(
            "actual_qty_kg IS NULL OR actual_qty_kg >= 0",
            name="ck_order_items_actual_qty_nonneg",
        ),
        CheckConstraint(
            "actual_qty_kg IS NULL OR actual_qty_kg <= qty_kg",
            name="ck_order_items_actual_le_qty",
        ),
        CheckConstraint("price_per_kg > 0", name="ck_order_items_price_pos"),
        CheckConstraint("subtotal >= 0", name="ck_order_items_subtotal_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("orders.order_id"),
        nullable=False,
        index=True,
    )
    product_id: Mapped[str] = mapped_column(String(30), nullable=False)
    category_code: Mapped[CategoryCode] = mapped_column(
        enum_type(CategoryCode, "category_code_enum"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    qty_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    actual_qty_kg: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    price_per_kg: Mapped[int] = mapped_column(Integer, nullable=False)
    subtotal: Mapped[int] = mapped_column(Integer, nullable=False)

    order: Mapped["Order"] = relationship(back_populates="items")
    allocations: Mapped[list["OrderItemAllocation"]] = relationship(
        back_populates="order_item",
        passive_deletes=True,
    )


class OrderItemAllocation(Base):
    __tablename__ = "order_item_allocations"
    __table_args__ = (
        UniqueConstraint("order_item_id", "batch_id", name="uq_order_item_alloc_item_batch"),
        CheckConstraint("qty_kg >= 0", name="ck_order_item_alloc_qty_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_item_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("order_items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    batch_id: Mapped[str] = mapped_column(
        String(30),
        ForeignKey("batches.batch_id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    qty_kg: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    order_item: Mapped["OrderItem"] = relationship(back_populates="allocations")
    batch: Mapped["Batch"] = relationship(back_populates="allocations")
