"""Temuan minor tinjauan: kapasitas pada keputusan ulang dan susut lintas item."""

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import clock
from app.models import Batch, Order, OrderItem, OrderItemAllocation
from app.models.enums import CategoryCode, DeliveryStatus
from app.repositories import master as master_repo
from app.services import routing_recommendation


def test_capacity_note_uses_free_stock_not_intake_weight(
    seeded: TestClient, db_session: Session
) -> None:
    batch = db_session.get(Batch, "BATCH-BDG-006")
    cold_storage = master_repo.cold_storage(db_session)
    batch.weight_kg = Decimal("500.00")
    batch.available_kg = Decimal("5.00")
    result = routing_recommendation.compute(batch, cold_storage, 21.5, clock.now())
    option = next(o for o in result.options if o.route.value == "COLD_STORAGE")
    assert not any("melebihi" in note for note in option.notes)


def test_reweigh_across_two_items_leaves_item_id_empty(
    seeded: TestClient, db_session: Session
) -> None:
    row = db_session.execute(
        select(OrderItemAllocation)
        .join(OrderItem, OrderItemAllocation.order_item_id == OrderItem.id)
        .join(Order, OrderItem.order_id == Order.order_id)
        .where(Order.delivery_status != DeliveryStatus.SELESAI, OrderItemAllocation.qty_kg > 0)
        .limit(1)
    ).scalar_one()
    first = db_session.get(OrderItem, row.order_item_id)
    other = next(c for c in CategoryCode if c != first.category_code)
    second = OrderItem(
        order_id=first.order_id,
        product_id="CAT-UJI-KEDUA",
        category_code=other,
        title="Item kedua",
        qty_kg=Decimal("2.00"),
        price_per_kg=first.price_per_kg,
        subtotal=2 * first.price_per_kg,
    )
    db_session.add(second)
    db_session.flush()
    db_session.add(
        OrderItemAllocation(
            order_item_id=second.id,
            batch_id=row.batch_id,
            qty_kg=Decimal("2.00"),
            created_at=clock.now(),
        )
    )
    db_session.commit()
    expected = float(row.qty_kg) + 2.0
    response = seeded.post(
        f"/api/batches/{row.batch_id}/reweigh",
        json={
            "order_id": first.order_id,
            "recorded_location": "HUB",
            "expected_kg": expected,
            "actual_kg": 0.5,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["log"]["order_item_id"] is None
