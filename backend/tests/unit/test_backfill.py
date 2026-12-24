"""Backfill alokasi PRE_ORDER terkonfirmasi (BR-16, BR-19, BR-23)."""

from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import clock
from app.models import (
    Batch,
    BatchWeightLog,
    DeliveryStatus,
    Order,
    OrderItem,
    OrderItemAllocation,
    OrderType,
    PaymentStatus,
    RecordedLocation,
    ShrinkageReason,
)
from app.models.enums import CategoryCode
from app.seed import seed
from app.services.backfill import backfill_preorders

SIM_NOW = datetime.fromisoformat("2026-12-19T12:00:00+08:00")


@pytest.fixture
def db(db_session: Session) -> Session:
    seed(db_session)
    clock.set_simulated_now(SIM_NOW)
    return db_session


def make_order(
    db: Session,
    order_id: str,
    qty: str,
    price: int = 55000,
    age_hours: int = 1,
    status: DeliveryStatus = DeliveryStatus.SEDANG_DISIAPKAN,
    delivery: date = date(2026, 12, 22),
    plan: str | None = None,
) -> OrderItem:
    created = SIM_NOW - timedelta(hours=age_hours)
    order = Order(
        order_id=order_id,
        buyer_id=1,
        order_type=OrderType.PRE_ORDER,
        payment_status=PaymentStatus.LUNAS,
        recipient_name="Uji",
        recipient_phone="081200000009",
        delivery_location_id="LOC-PBL-01",
        requested_delivery_date=delivery,
        delivery_date=delivery,
        total_amount=0,
        delivery_status=status,
        trip_recommendation_id=plan,
        created_at=created,
        updated_at=created,
    )
    item = OrderItem(
        order=order,
        product_id="CAT-PREM-A",
        category_code=CategoryCode.PREMIUM_GRADE_A,
        title="Stroberi Premium — Grade A",
        qty_kg=Decimal(qty),
        price_per_kg=price,
        subtotal=int(Decimal(qty) * price),
    )
    db.add_all([order, item])
    db.commit()
    return item


def allocated(db: Session, item: OrderItem) -> dict[str, Decimal]:
    rows = db.execute(
        select(OrderItemAllocation).where(OrderItemAllocation.order_item_id == item.id)
    ).scalars()
    return {row.batch_id: row.qty_kg for row in rows}


def check_br19(db: Session) -> None:
    for batch in db.execute(select(Batch)).scalars():
        rows = db.execute(
            select(OrderItemAllocation).where(OrderItemAllocation.batch_id == batch.batch_id)
        ).scalars()
        total = batch.available_kg + batch.total_shrinkage_kg + batch.total_offline_sold_kg
        total += sum((r.qty_kg for r in rows), Decimal("0"))
        assert total == batch.weight_kg


def test_oldest_order_first_and_partial(db: Session) -> None:
    newer = make_order(db, "ORD-NEW", "20", age_hours=1)
    older = make_order(db, "ORD-OLD", "20", age_hours=5)
    backfill_preorders(db)
    assert allocated(db, older) == {"BATCH-BDG-001": Decimal("20.00")}
    assert allocated(db, newer) == {"BATCH-BDG-001": Decimal("5.00")}
    check_br19(db)


def test_fefo_across_batches(db: Session) -> None:
    second = db.get(Batch, "BATCH-BDG-006")
    second.status = "TERSEDIA_DI_KATALOG"
    second.current_location = "COLD_STORAGE"
    second.cold_storage_id = "CS-01"
    second.remaining_shelf_life_hours = 98.0  # lebih tua daripada 001 (sekitar 102,6)
    db.commit()
    item = make_order(db, "ORD-A", "30", delivery=date(2026, 12, 21))
    backfill_preorders(db)
    assert allocated(db, item) == {
        "BATCH-BDG-006": Decimal("20.00"),
        "BATCH-BDG-001": Decimal("10.00"),
    }
    check_br19(db)


def test_floor_above_agreed_price_is_skipped(db: Session) -> None:
    item = make_order(db, "ORD-LOW", "10", price=34000)
    backfill_preorders(db)
    assert allocated(db, item) == {}


def test_ignored_orders(db: Session) -> None:
    waiting = make_order(db, "ORD-W", "10", status=DeliveryStatus.MENUNGGU_NEGOSIASI)
    planned = make_order(db, "ORD-P", "10", plan="REC-AI-101")
    too_late = make_order(db, "ORD-L", "10", delivery=date(2026, 12, 31))  # BR-23
    backfill_preorders(db)
    assert allocated(db, waiting) == allocated(db, planned) == allocated(db, too_late) == {}


def test_running_twice_does_not_double_allocate(db: Session) -> None:
    item = make_order(db, "ORD-A", "10")
    backfill_preorders(db)
    backfill_preorders(db)
    assert allocated(db, item) == {"BATCH-BDG-001": Decimal("10.00")}
    check_br19(db)


def test_shrinkage_is_not_topped_up(db: Session) -> None:
    item = make_order(db, "ORD-A", "10")
    backfill_preorders(db)
    row = db.execute(
        select(OrderItemAllocation).where(OrderItemAllocation.order_item_id == item.id)
    ).scalar_one()
    batch = db.get(Batch, "BATCH-BDG-001")
    row.qty_kg -= Decimal("1.00")
    batch.total_shrinkage_kg += Decimal("1.00")
    db.add(
        BatchWeightLog(
            batch_id=batch.batch_id,
            order_id="ORD-A",
            recorded_location=RecordedLocation.COLD_STORAGE,
            expected_kg=Decimal("10"),
            actual_kg=Decimal("9"),
            shrinkage_kg=Decimal("1"),
            reason=ShrinkageReason.PENYUSUTAN_ALAMI,
            recorded_at=SIM_NOW,
        )
    )
    db.commit()
    backfill_preorders(db)
    assert allocated(db, item) == {"BATCH-BDG-001": Decimal("9.00")}
    check_br19(db)
