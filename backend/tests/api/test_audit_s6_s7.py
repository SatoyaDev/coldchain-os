"""Tes temuan audit S6-S7 (BR-01, BR-16, BR-19, BR-22, BR-25)."""

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core import clock
from app.models import Batch, ColdStorage, Order
from app.repositories import batch as batch_repo
from app.services import simulation
from app.services.backfill import backfill_preorders
from app.services.planning import request_auto_plan

from .conftest import get_batch

PREORDER = "CAT-PREM-A"


def body(qty: float = 100.0, **overrides: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "buyer_name": "Dapur MBG Denpasar Barat",
        "buyer_type": "DAPUR_MBG",
        "recipient_name": "Pak Made",
        "recipient_phone": "081200000001",
        "delivery_location_id": "LOC-PBL-01",
        "delivery_date": "2026-12-23",
        "items": [{"product_id": PREORDER, "qty_kg": qty}],
    }
    data.update(overrides)
    return data


def confirmed_preorder(client: TestClient, qty: float = 100.0) -> str:
    order_id = client.post("/api/orders", json=body(qty)).json()["order_id"]
    deal = {"product_id": PREORDER, "agreed_qty_kg": qty, "agreed_price_per_kg": 60000}
    response = client.post(
        f"/api/orders/{order_id}/confirm-negotiation",
        json={"items": [deal], "agreed_delivery_date": "2026-12-21"},
    )
    assert response.status_code == 200, response.text
    return order_id


def order_of(client: TestClient, order_id: str) -> dict[str, Any]:
    return next(o for o in client.get("/api/orders").json() if o["order_id"] == order_id)


def allocated(client: TestClient, order_id: str) -> float:
    items = order_of(client, order_id)["items"]
    return sum(a["qty_kg"] for i in items for a in i["allocations"])


# 1. Backfill
def test_backfill_melewati_pesanan_yang_tanggal_kirimnya_lewat(
    seeded: TestClient, db_session: Session
) -> None:
    order_id = confirmed_preorder(seeded)
    before = allocated(seeded, order_id)
    order = db_session.get(Order, order_id)
    order.delivery_date = clock.now().date() - timedelta(days=1)
    free = db_session.get(Batch, "BATCH-BDG-001")
    free.available_kg = Decimal("10")
    db_session.flush()
    backfill_preorders(db_session)
    db_session.commit()
    assert allocated(seeded, order_id) == before
    assert date.fromisoformat(order_of(seeded, order_id)["delivery_date"]) < clock.now().date()


# 2. Timbang ulang
@pytest.mark.parametrize(
    ("batch_id", "location"), [("BATCH-BDG-001", "HUB"), ("BATCH-BDG-002", "COLD_STORAGE")]
)
def test_timbang_ulang_lokasi_harus_cocok(seeded: TestClient, batch_id: str, location: str) -> None:
    response = seeded.post(
        f"/api/batches/{batch_id}/reweigh",
        json={
            "recorded_location": location,
            "expected_kg": 5,
            "actual_kg": 4,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )
    assert response.status_code == 400, response.text
    assert "lokasi" in response.json()["detail"].lower()


def test_timbang_ulang_batch_di_pembeli_ditolak(seeded: TestClient, db_session: Session) -> None:
    db_session.get(Batch, "BATCH-BDG-001").current_location = "PEMBELI"
    db_session.commit()
    response = seeded.post(
        "/api/batches/BATCH-BDG-001/reweigh",
        json={
            "recorded_location": "HUB",
            "expected_kg": 5,
            "actual_kg": 4,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )
    assert response.status_code == 400, response.text


def test_peringatan_preorder_parsial_menyebut_sisa_backfill(seeded: TestClient) -> None:
    order_id = confirmed_preorder(seeded)
    row = order_of(seeded, order_id)["items"][0]["allocations"][0]
    batch = get_batch(seeded, row["batch_id"])
    response = seeded.post(
        f"/api/batches/{row['batch_id']}/reweigh",
        json={
            "order_id": order_id,
            "recorded_location": batch["current_location"],
            "expected_kg": row["qty_kg"],
            "actual_kg": row["qty_kg"] - 1,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )
    assert response.status_code == 201, response.text
    warning = response.json()["warnings"][0]
    assert f"{row['qty_kg'] - 1:g} kg sudah teralokasi" in warning
    assert f"{100 - row['qty_kg']:g} kg menunggu backfill" in warning


# 3. Simulator
def test_batas_suhu_dibaca_dari_yaml(seeded: TestClient, monkeypatch) -> None:
    params = simulation.load_domain_params()
    params["simulation"]["storage_temp_max_c"] = 10.0
    monkeypatch.setattr(simulation, "load_domain_params", lambda: params)
    response = seeded.post("/api/simulate/temperature", json={"storage_temp_c": 11})
    assert response.status_code == 422, response.text


def test_ubah_suhu_memicu_rencana_otomatis(seeded: TestClient, monkeypatch) -> None:
    calls: list[str] = []
    monkeypatch.setattr(simulation, "request_auto_plan", lambda db, t: calls.append(t))
    response = seeded.post("/api/simulate/temperature", json={"storage_temp_c": 3})
    assert response.status_code == 200, response.text
    assert calls == ["WAKTU"]
    assert hasattr(simulation.set_temperature, "__wrapped__")


def test_advance_time_tidak_menyentuh_updated_at_batch_yang_sudah_keluar(
    seeded: TestClient, db_session: Session
) -> None:
    gone = db_session.get(Batch, "BATCH-BDG-001")
    gone.current_location = "PEMBELI"
    db_session.commit()
    before = gone.updated_at
    assert seeded.post("/api/simulate/advance-time", json={"hours": 2}).status_code == 200
    db_session.expire_all()
    assert db_session.get(Batch, "BATCH-BDG-001").updated_at == before
    moved = db_session.get(Batch, "BATCH-BDG-002").updated_at
    assert moved.hour == 14


# 4. Alokasi nol bukan alokasi aktif
def test_alokasi_nol_tidak_dianggap_aktif(seeded: TestClient, db_session: Session) -> None:
    from app.models import OrderItemAllocation

    query = db_session.query(OrderItemAllocation).filter_by(batch_id="BATCH-BDG-003")
    assert batch_repo.has_active_allocation(db_session, "BATCH-BDG-003")
    query.update({"qty_kg": Decimal("0")})
    assert not batch_repo.has_active_allocation(db_session, "BATCH-BDG-003")


# 5. Jual offline
def test_jual_offline_ditolak_bila_batch_sudah_masuk_rencana(
    seeded: TestClient, db_session: Session
) -> None:
    db_session.get(Batch, "BATCH-BDG-002").trip_recommendation_id = "REC-AI-101"
    db_session.commit()
    response = seeded.post("/api/batches/BATCH-BDG-002/offline-sale", json={"qty_kg": 1})
    assert response.status_code == 400, response.text
    assert "rencana" in response.json()["detail"]


# 6a. Floor mengabaikan batch yang belum diputuskan
def test_floor_nego_mengabaikan_batch_menunggu_keputusan(seeded: TestClient, make_batch) -> None:
    make_batch(None, production_cost_per_kg=80000, normal_price_per_kg=90000)
    confirmed_preorder(seeded)


# 6b. Pesanan susut habis tidak hilang diam-diam
def test_pesanan_susut_habis_tercatat_di_unassigned(
    seeded: TestClient, db_session: Session
) -> None:
    response = seeded.post(
        "/api/batches/BATCH-BDG-003/reweigh",
        json={
            "order_id": "ORD-20261219-02",
            "recorded_location": "HUB",
            "expected_kg": 18,
            "actual_kg": 0,
            "reason": "RUSAK_SORTIR",
        },
    )
    assert response.status_code == 201, response.text
    plan = seeded.get("/api/ai/recommendations").json()[0]
    found = {u["id"]: u["reason"] for u in plan["unassigned_items"]}
    assert "susut" in found["ORD-20261219-02"]


def test_alasan_unassigned_diperbarui(seeded: TestClient, make_batch, db_session: Session) -> None:
    cs = db_session.query(ColdStorage).one()
    cs.capacity_total_kg = Decimal("95")
    db_session.commit()
    make_batch("COLD_STORAGE", weight_kg=10.0)

    def reason() -> str:
        return seeded.get("/api/ai/recommendations").json()[0]["unassigned_items"][0]["reason"]

    assert "sisa 5 kg" in reason()
    cs.capacity_total_kg = Decimal("93")
    request_auto_plan(db_session, "MANUAL")
    db_session.commit()
    assert "sisa 3 kg" in reason()


# 6c. Satu definisi "terpakai + dipesan"
def test_peringatan_rencana_sama_dengan_environment(
    seeded: TestClient, make_batch, db_session: Session
) -> None:
    db_session.query(ColdStorage).one().capacity_total_kg = Decimal("95")
    db_session.commit()
    make_batch("COLD_STORAGE", weight_kg=10.0)
    warning = seeded.get("/api/environment").json()["capacity_warning"]
    assert warning in seeded.get("/api/ai/recommendations").json()[0]["warnings"]


# 7. Telepon
@pytest.mark.parametrize("phone", ["abc1", "0812", "0812-abc-0001", "1" * 16, "08120000 0001x"])
def test_telepon_tidak_valid(seeded: TestClient, phone: str) -> None:
    response = seeded.post(
        "/api/orders", json=body(1.0, recipient_phone=phone, delivery_date="2026-12-21")
    )
    assert response.status_code == 422, response.text


@pytest.mark.parametrize("phone", ["081200000001", "+62 812-0000-0001", " 0812 0000 0001 "])
def test_telepon_valid(seeded: TestClient, phone: str) -> None:
    response = seeded.post(
        "/api/orders", json=body(1.0, recipient_phone=phone, delivery_date="2026-12-21")
    )
    assert response.status_code == 201, response.text


# Opsi A: pre-order lewat tanggal yang belum penuh ditandai untuk pengelola
def test_preorder_lewat_tanggal_ditandai(seeded: TestClient, db_session: Session) -> None:
    order_id = confirmed_preorder(seeded)
    db_session.get(Order, order_id).delivery_date = clock.now().date() - timedelta(days=1)
    request_auto_plan(db_session, "MANUAL")
    db_session.commit()
    reasons = {
        u["id"]: u["reason"]
        for plan in seeded.get("/api/ai/recommendations").json()
        for u in plan["unassigned_items"]
    }
    assert "Tanggal kirim sudah lewat" in reasons[order_id]
