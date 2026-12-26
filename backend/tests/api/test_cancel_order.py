"""Pembatalan pesanan oleh pembeli: hanya sebelum ``SIAP_DIKIRIM`` (BR-15, BR-19)."""

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Batch, BatchWeightLog, Order, OrderItemAllocation

ORDER_02 = "ORD-20261219-02"  # SEDANG_DISIAPKAN, 18 kg dari BATCH-BDG-003


def cancel(client: TestClient, order_id: str, body: dict | None = None):
    return client.post(f"/api/orders/{order_id}/cancel", json=body)


def order_of(client: TestClient, order_id: str) -> dict:
    return next(o for o in client.get("/api/orders").json() if o["order_id"] == order_id)


def invariant_holds(db: Session) -> bool:
    db.expire_all()
    for batch in db.query(Batch):
        allocated = sum(
            (a.qty_kg for a in db.query(OrderItemAllocation).filter_by(batch_id=batch.batch_id)),
            Decimal("0"),
        )
        total = batch.available_kg + allocated + batch.total_shrinkage_kg
        if total + batch.total_offline_sold_kg != batch.weight_kg:
            return False
    return True


def test_batal_mengembalikan_stok(seeded: TestClient, db_session: Session) -> None:
    before = db_session.get(Batch, "BATCH-BDG-003").available_kg
    response = cancel(seeded, ORDER_02, {"reason": "Acara ditunda"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["delivery_status"] == "DIBATALKAN"
    assert body["cancel_reason"] == "Acara ditunda"
    assert body["cancelled_at"].startswith("2026-12-19T12:00")
    assert body["payment_status"] == "LUNAS"
    assert [s["step"] for s in body["tracking_steps"]] == ["SEDANG_DISIAPKAN", "DIBATALKAN"]
    assert all(a["qty_kg"] == 0 for i in body["items"] for a in i["allocations"])
    db_session.expire_all()
    assert db_session.get(Batch, "BATCH-BDG-003").available_kg == before + Decimal("18")
    assert invariant_holds(db_session)


def test_batal_tanpa_body_dan_keluar_dari_draf_rencana(seeded: TestClient) -> None:
    assert cancel(seeded, ORDER_02).status_code == 200
    for plan in seeded.get("/api/ai/recommendations").json():
        if plan["status"] == "DITOLAK":
            continue
        cargos = [c["order_id"] for s in plan["stops"] for c in s["loads"]]
        assert ORDER_02 not in cargos


def test_batal_preorder_menunggu_negosiasi(seeded: TestClient, db_session: Session) -> None:
    waiting = db_session.query(Order).filter_by(delivery_status="MENUNGGU_NEGOSIASI").first()
    response = cancel(seeded, waiting.order_id)
    assert response.status_code == 200, response.text
    assert response.json()["whatsapp_url"] is None
    steps = [s["step"] for s in response.json()["tracking_steps"]]
    assert steps == ["MENUNGGU_NEGOSIASI", "DIBATALKAN"]


def test_batal_ditolak(seeded: TestClient, db_session: Session) -> None:
    assert cancel(seeded, "ORD-20261219-99").status_code == 404
    ready = seeded.patch(f"/api/orders/{ORDER_02}/status", json={"delivery_status": "SIAP_DIKIRIM"})
    assert ready.status_code == 200, ready.text
    response = cancel(seeded, ORDER_02)
    assert response.status_code == 400
    assert "tidak bisa dibatalkan" in response.json()["detail"]


def test_batal_dua_kali_tidak_menggandakan_stok(seeded: TestClient, db_session: Session) -> None:
    assert cancel(seeded, ORDER_02).status_code == 200
    after = seeded.get("/api/batches").json()
    assert cancel(seeded, ORDER_02).status_code == 400
    assert seeded.get("/api/batches").json() == after


def test_batal_ditolak_bila_sudah_masuk_rencana_disetujui(
    seeded: TestClient, db_session: Session
) -> None:
    db_session.get(Order, ORDER_02).trip_recommendation_id = "REC-AI-101"
    db_session.commit()
    assert cancel(seeded, ORDER_02).status_code == 400


def test_pesanan_batal_tidak_bisa_diproses_lagi(seeded: TestClient, db_session: Session) -> None:
    logs = db_session.query(BatchWeightLog).count()
    assert cancel(seeded, ORDER_02).status_code == 200
    ready = seeded.patch(f"/api/orders/{ORDER_02}/status", json={"delivery_status": "SIAP_DIKIRIM"})
    assert ready.status_code == 400
    reweigh = seeded.post(
        "/api/batches/BATCH-BDG-003/reweigh",
        json={
            "order_id": ORDER_02,
            "recorded_location": "HUB",
            "expected_kg": 1,
            "actual_kg": 0,
            "reason": "RUSAK_SORTIR",
        },
    )
    assert reweigh.status_code == 400
    assert db_session.query(BatchWeightLog).count() == logs
    listed = seeded.get("/api/orders?delivery_status=DIBATALKAN").json()
    assert [o["order_id"] for o in listed] == [ORDER_02]
