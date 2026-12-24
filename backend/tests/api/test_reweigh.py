"""POST .../reweigh dan GET .../weight-logs (BR-19, tanpa top-up)."""

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Batch, ColdStorage, Order, OrderItem, OrderItemAllocation, TripStopCargo
from app.models.enums import DeliveryStatus
from tests.api.conftest import assert_br19

ORDER_03 = "ORD-20261219-03"
URL = "/api/batches/BATCH-BDG-001/reweigh"


def payload(**overrides):
    body = {
        "order_id": ORDER_03,
        "recorded_location": "COLD_STORAGE",
        "expected_kg": 15.0,
        "actual_kg": 14.5,
        "reason": "PENYUSUTAN_ALAMI",
    }
    body.update(overrides)
    return {k: v for k, v in body.items() if v is not None}


def cargo_of(db_session: Session, order_id: str) -> TripStopCargo:
    return db_session.execute(
        select(TripStopCargo).where(
            TripStopCargo.order_id == order_id, TripStopCargo.action == "LOAD"
        )
    ).scalar_one()


def capacity(db_session: Session) -> Decimal:
    db_session.expire_all()
    return db_session.get(ColdStorage, "CS-01").capacity_used_kg


def test_reweigh_order_allocation(seeded: TestClient, db_session: Session) -> None:
    cargo = cargo_of(db_session, ORDER_03)
    response = seeded.post(
        URL, json=payload(trip_stop_id=cargo.trip_stop_id, trip_stop_cargo_id=cargo.id)
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["shortage_kg"] == 0.5
    assert body["warnings"] == [
        "Pesanan ORD-20261219-03 menerima 14.5 kg dari 15.0 kg dipesan (susut 0.5 kg). "
        "Tagihan disesuaikan."
    ]
    assert body["log"]["shrinkage_kg"] == 0.5 and body["log"]["log_id"]
    assert body["batch"]["available_kg"] == 25.0
    assert body["batch"]["total_shrinkage_kg"] == 1.0
    item = body["order"]["items"][0]
    assert item["qty_kg"] == 15.0 and item["actual_qty_kg"] == 14.5
    assert item["subtotal"] == 797500 == body["order"]["total_amount"]
    assert item["allocations"] == [{"batch_id": "BATCH-BDG-001", "qty_kg": 14.5}]
    assert body["order"]["tracking_steps"][0]["step"] == "SEDANG_DISIAPKAN"
    assert capacity(db_session) == Decimal("64.50")
    assert cargo_of(db_session, ORDER_03).actual_qty_kg == Decimal("14.50")
    assert_br19(db_session, "BATCH-BDG-001")


def test_reweigh_free_stock(seeded: TestClient, db_session: Session) -> None:
    body = seeded.post(URL, json=payload(order_id=None, expected_kg=25, actual_kg=24)).json()
    assert body["order"] is None and body["shortage_kg"] == 0.0
    assert body["batch"]["available_kg"] == 24.0
    assert capacity(db_session) == Decimal("64.00")
    assert_br19(db_session, "BATCH-BDG-001")


def test_hub_stock_does_not_touch_cold_storage(seeded: TestClient, db_session: Session) -> None:
    seeded.post(
        "/api/batches/BATCH-BDG-002/reweigh",
        json=payload(order_id=None, recorded_location="HUB", expected_kg=25, actual_kg=24),
    )
    assert capacity(db_session) == Decimal("65.00")
    assert_br19(db_session, "BATCH-BDG-002")


def test_capacity_never_negative(seeded: TestClient, db_session: Session) -> None:
    db_session.get(ColdStorage, "CS-01").capacity_used_kg = Decimal("0.20")
    db_session.commit()
    assert seeded.post(URL, json=payload()).status_code == 201
    assert capacity(db_session) == Decimal("0.00")


def test_reweigh_errors(seeded: TestClient, db_session: Session) -> None:
    other_cargo = cargo_of(db_session, "ORD-20261219-02")
    cases = [
        (payload(actual_kg=15.5), 400, "Berat aktual tidak boleh melebihi berat tercatat."),
        (payload(actual_kg=15), 400, "Tidak ada selisih berat untuk dicatat."),
        (payload(expected_kg=14.9, actual_kg=14), 400, None),
        (payload(order_id="ORD-20261219-04", expected_kg=9.5, actual_kg=9), 400, None),
        (payload(order_id=None, expected_kg=26, actual_kg=20), 400, None),
        (payload(trip_stop_cargo_id=other_cargo.id), 400, None),
        (payload(order_id="ORD-X"), 404, None),
        (payload(trip_stop_id=9999), 404, None),
        (payload(trip_stop_cargo_id=9999), 404, None),
        (payload(actual_kg=-1), 422, None),
    ]
    for body, status, detail in cases:
        response = seeded.post(URL, json=body)
        assert response.status_code == status, (body, response.text)
        if detail:
            assert response.json() == {"detail": detail}
    assert seeded.post("/api/batches/X/reweigh", json=payload()).status_code == 404
    assert_br19(db_session, "BATCH-BDG-001")


def test_weight_logs_newest_first(seeded: TestClient) -> None:
    seeded.post(URL, json=payload())
    logs = seeded.get("/api/batches/BATCH-BDG-001/weight-logs").json()
    assert [log["order_id"] for log in logs] == [ORDER_03, "ORD-20261219-04"]
    assert seeded.get("/api/batches/X/weight-logs").status_code == 404


def test_weight_log_records_order_item(seeded: TestClient, db_session: Session) -> None:
    """4A: log dengan pesanan menunjuk item yang dipotong; stok bebas tanpa item."""
    free = seeded.post(
        "/api/batches/BATCH-BDG-002/reweigh",
        json={
            "recorded_location": "HUB",
            "expected_kg": 10.0,
            "actual_kg": 9.0,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )
    assert free.status_code == 201, free.text
    assert free.json()["log"]["order_item_id"] is None

    row = db_session.execute(
        select(OrderItemAllocation)
        .join(OrderItem, OrderItemAllocation.order_item_id == OrderItem.id)
        .join(Order, OrderItem.order_id == Order.order_id)
        .where(Order.delivery_status != DeliveryStatus.SELESAI, OrderItemAllocation.qty_kg > 0)
        .limit(1)
    ).scalar_one()
    item_id, batch_id, qty = row.order_item_id, row.batch_id, float(row.qty_kg)
    order_id = db_session.get(OrderItem, item_id).order_id
    linked = seeded.post(
        f"/api/batches/{batch_id}/reweigh",
        json={
            "order_id": order_id,
            "recorded_location": "HUB",
            "expected_kg": qty,
            "actual_kg": qty - 0.5,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )
    assert linked.status_code == 201, linked.text
    assert linked.json()["log"]["order_item_id"] == item_id


def test_actual_above_cargo_quantity_is_rejected(seeded: TestClient, db_session: Session) -> None:
    cargo = cargo_of(db_session, ORDER_03)
    cargo.qty_kg = Decimal("10.00")
    db_session.commit()
    response = seeded.post(URL, json=payload(trip_stop_cargo_id=cargo.id))
    assert response.status_code == 400, response.text
    assert response.json() == {"detail": "Berat aktual melebihi berat muatan."}
    assert_br19(db_session, "BATCH-BDG-001")


def test_order_reweigh_that_empties_batch_marks_it_sold_out(
    seeded: TestClient, db_session: Session
) -> None:
    batch = db_session.get(Batch, "BATCH-BDG-001")
    batch.total_offline_sold_kg += batch.available_kg
    batch.available_kg = Decimal("0.00")
    db_session.commit()
    response = seeded.post(URL, json=payload(actual_kg=0))
    assert response.status_code == 201, response.text
    assert response.json()["batch"]["status"] == "HABIS_TERJUAL"
    assert_br19(db_session, "BATCH-BDG-001")
