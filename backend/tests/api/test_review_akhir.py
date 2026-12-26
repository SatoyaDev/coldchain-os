"""Tes temuan review akhir S6-S7 (BR-19, BR-24)."""

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import BatchWeightLog, Order, OrderItem, TripStopCargo
from app.models.enums import DeliveryStatus
from app.repositories import batch as batch_repo
from app.services import routing_recommendation

ORDER_02 = "ORD-20261219-02"
ORDER_03 = "ORD-20261219-03"  # 15 kg dari BATCH-BDG-001, punya muatan di REC-AI-101
ORDER_04 = "ORD-20261219-04"


def test_pesanan_batal_tanpa_cancelled_at_tetap_tampil(
    seeded: TestClient, db_session: Session
) -> None:
    order = db_session.get(Order, ORDER_02)
    order.delivery_status = DeliveryStatus.DIBATALKAN
    order.cancelled_at = None
    db_session.commit()
    response = seeded.get("/api/orders?delivery_status=DIBATALKAN")
    assert response.status_code == 200, response.text
    last = response.json()[0]["tracking_steps"][-1]
    assert last["step"] == "DIBATALKAN" and last["time"] is None


def test_alokasi_pesanan_batal_tidak_dianggap_aktif(
    seeded: TestClient, db_session: Session
) -> None:
    assert batch_repo.has_active_allocation(db_session, "BATCH-BDG-003")
    db_session.get(Order, ORDER_02).delivery_status = DeliveryStatus.DIBATALKAN
    db_session.flush()
    assert not batch_repo.has_active_allocation(db_session, "BATCH-BDG-003")


def test_log_seed_menunjuk_item_dan_tidak_ganda(seeded: TestClient, db_session: Session) -> None:
    assert seeded.post("/api/demo/reset").status_code == 200
    log = db_session.query(BatchWeightLog).filter_by(order_id=ORDER_04).one()
    item = db_session.query(OrderItem).filter_by(order_id=ORDER_04).one()
    assert log.order_item_id == item.id


def test_rekomendasi_seed_menghitung_stok_dipesan(seeded: TestClient, monkeypatch) -> None:
    original = routing_recommendation.compute
    booked: list[Decimal] = []

    def spy(*args, **kwargs):
        booked.append(args[4] if len(args) > 4 else kwargs.get("booked_kg", Decimal("0")))
        return original(*args, **kwargs)

    monkeypatch.setattr(routing_recommendation, "compute", spy)
    assert seeded.post("/api/demo/reset").status_code == 200
    assert booked and all(value == Decimal("25") for value in booked)


def _reweigh(client: TestClient, cargo: TripStopCargo, expected: float, actual: float):
    return client.post(
        "/api/batches/BATCH-BDG-001/reweigh",
        json={
            "order_id": ORDER_03,
            "trip_stop_cargo_id": cargo.id,
            "recorded_location": "COLD_STORAGE",
            "expected_kg": expected,
            "actual_kg": actual,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )


def _cargo(db: Session) -> TripStopCargo:
    return db.query(TripStopCargo).filter_by(order_id=ORDER_03, action="LOAD").one()


def test_expected_harus_sama_dengan_berat_muatan(seeded: TestClient, db_session: Session) -> None:
    cargo = _cargo(db_session)
    cargo.qty_kg = Decimal("20")
    db_session.commit()
    response = _reweigh(seeded, cargo, 15, 14)
    assert response.status_code == 400, response.text
    assert "berat muatan" in response.json()["detail"]


def test_timbang_ulang_kedua_memakai_berat_aktual_muatan(
    seeded: TestClient, db_session: Session
) -> None:
    cargo = _cargo(db_session)
    assert _reweigh(seeded, cargo, 15, 14.5).status_code == 201
    second = _reweigh(seeded, cargo, 14.5, 14)
    assert second.status_code == 201, second.text
