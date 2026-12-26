"""Tes rencana otomatis (BR-25), kapasitas cold storage, dan ``GET /api/ai/recommendations``."""

from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import ColdStorage, TripRecommendation
from app.services.planning import request_auto_plan


def plans(client: TestClient) -> dict[str, dict[str, Any]]:
    response = client.get("/api/ai/recommendations")
    assert response.status_code == 200, response.text
    return {r["recommendation_id"]: r for r in response.json()}


def replan(db: Session) -> None:
    request_auto_plan(db, "MANUAL")
    db.commit()


def loaded(plan: dict[str, Any]) -> dict[str, float]:
    result: dict[str, float] = {}
    for stop in plan["stops"]:
        for cargo in stop["loads"]:
            key = cargo["order_id"] or cargo["batch_id"]
            result[key] = result.get(key, 0) + cargo["qty_kg"]
    return result


def everywhere(client: TestClient) -> dict[str, float]:
    result: dict[str, float] = {}
    for plan in plans(client).values():
        if plan["status"] != "DITOLAK":
            result |= loaded(plan)
    return result


def test_reset_tidak_mengubah_draf_seed(client: TestClient) -> None:
    assert client.post("/api/demo/reset").status_code == 200
    found = plans(client)
    seed_plan = found["REC-AI-101"]
    assert seed_plan["status"] == "MENUNGGU_PERSETUJUAN"
    assert seed_plan["discussion_history"] == []
    assert seed_plan["metrics"]["total_distance_km"] == 142
    assert list(found) == ["REC-AI-101"]


def test_bentuk_respons_dan_filter(seeded: TestClient) -> None:
    plan = plans(seeded)["REC-AI-101"]
    assert plan["vehicle"]["vehicle_id"] == "VEH-02"
    assert set(plan["batch_ids"]) >= {"BATCH-BDG-001", "BATCH-BDG-002"}
    assert plan["stops"][0]["location_name"]
    assert len(plan["tool_calls"]) == 5
    empty = seeded.get("/api/ai/recommendations", params={"status": "SELESAI"})
    assert empty.json() == []


def test_keputusan_alokasi_memperbarui_draf(seeded: TestClient, make_batch) -> None:
    batch = make_batch("COLD_STORAGE", weight_kg=10.0)
    assert everywhere(seeded)[batch["batch_id"]] == 10.0
    plan = plans(seeded)["REC-AI-101"]
    assert plan["trigger"] == "ALOKASI_BATCH"
    assert plan["is_fallback_mode"] is True
    assert plan["discussion_history"][-1]["role"] == "AI"


def test_pemicu_kedua_tanpa_perubahan_tidak_menulis_ulang(
    seeded: TestClient, make_batch, db_session: Session
) -> None:
    make_batch("COLD_STORAGE", weight_kg=10.0)
    before = plans(seeded)
    replan(db_session)
    assert plans(seeded) == before


def test_jual_offline_habis_mengeluarkan_batch_dari_draf(seeded: TestClient, make_batch) -> None:
    batch_id = make_batch("COLD_STORAGE", weight_kg=10.0)["batch_id"]
    sold = seeded.post(f"/api/batches/{batch_id}/offline-sale", json={"qty_kg": 10.0})
    assert sold.status_code == 200, sold.text
    assert batch_id not in everywhere(seeded)


def test_cold_storage_penuh_masuk_unassigned(
    seeded: TestClient, make_batch, db_session: Session
) -> None:
    cs = db_session.query(ColdStorage).one()
    cs.capacity_total_kg = Decimal("95")  # terpakai 65, dipesan 25 oleh BATCH-BDG-002
    db_session.commit()
    batch = make_batch("COLD_STORAGE", weight_kg=10.0)
    notes = next(
        o for o in batch["routing_recommendation"]["options"] if o["route"] == "COLD_STORAGE"
    )["notes"]
    assert any("melebihi" in n for n in notes)
    assert any("hampir penuh" in n for n in notes)
    plan = plans(seeded)["REC-AI-101"]
    assert batch["batch_id"] not in loaded(plan)
    assert [u["id"] for u in plan["unassigned_items"]] == [batch["batch_id"]]
    assert "penuh" in plan["unassigned_items"][0]["reason"]
    # Dipesan 25 + 10 kg melebihi sisa 30 kg: peringatan rencana sama dengan /api/environment.
    assert any("cold storage penuh" in w for w in plan["warnings"])


def test_draf_kosong_ditolak(seeded: TestClient, db_session: Session) -> None:
    rec = db_session.get(TripRecommendation, "REC-AI-101")
    for batch_id in ("BATCH-BDG-002", "BATCH-BDG-004"):
        _empty_batch(db_session, batch_id)
    for order_id in ("ORD-20261219-02", "ORD-20261219-03"):
        _finish_order(db_session, order_id)
    db_session.commit()
    replan(db_session)
    db_session.refresh(rec)
    assert rec.status == "DITOLAK"
    assert rec.discussion_history[-1]["role"] == "AI"


def _empty_batch(db: Session, batch_id: str) -> None:
    from app.models import Batch

    db.get(Batch, batch_id).available_kg = Decimal("0")


def _finish_order(db: Session, order_id: str) -> None:
    from app.models import Order
    from app.models.enums import DeliveryStatus

    db.get(Order, order_id).delivery_status = DeliveryStatus.SELESAI


def test_pesanan_masuk_rencana_hanya_dalam_horizon(seeded: TestClient) -> None:
    body = {
        "buyer_name": "Dapur MBG Denpasar Barat",
        "buyer_type": "DAPUR_MBG",
        "recipient_name": "Pak Made",
        "recipient_phone": "081200000001",
        "delivery_location_id": "LOC-PBL-01",
        "delivery_date": "2026-12-22",
        "items": [{"product_id": "CAT-PREM-A", "qty_kg": 5.0}],
    }
    order_id = seeded.post("/api/orders", json=body).json()["order_id"]
    assert order_id not in everywhere(seeded)
    advanced = seeded.post("/api/simulate/advance-time", json={"hours": 48})
    assert advanced.status_code == 200, advanced.text
    assert everywhere(seeded)[order_id] == 5.0
    assert all(
        p["departure_time"] >= "2026-12-21T12"
        for p in plans(seeded).values()
        if p["status"] == "MENUNGGU_PERSETUJUAN"
    )


def test_rencana_disetujui_tidak_diubah(
    seeded: TestClient, make_batch, db_session: Session
) -> None:
    db_session.get(TripRecommendation, "REC-AI-101").status = "DISETUJUI"
    db_session.commit()
    before = plans(seeded)["REC-AI-101"]
    batch_id = make_batch("COLD_STORAGE", weight_kg=10.0)["batch_id"]
    found = plans(seeded)
    assert found["REC-AI-101"] == before
    assert batch_id in loaded(found["REC-AI-102"])


def _new_cold_batch(client: TestClient, make_batch, hours: float) -> dict[str, Any]:
    assert client.post("/api/simulate/advance-time", json={"hours": hours}).status_code == 200
    return make_batch("COLD_STORAGE", weight_kg=10.0)


def _plan_of(client: TestClient, key: str) -> dict[str, Any]:
    return next(p for p in plans(client).values() if p["status"] != "DITOLAK" and key in loaded(p))


def test_tidak_berangkat_sebelum_jam_paling_awal(seeded: TestClient, make_batch) -> None:
    batch = _new_cold_batch(seeded, make_batch, 11.5)  # 23:30
    plan = _plan_of(seeded, batch["batch_id"])
    assert plan["departure_time"].startswith("2026-12-20T05:00")
    assert plan["trip_date"] == "2026-12-20"


def test_tenggat_dini_hari_diangkut_malam_sebelumnya(seeded: TestClient, make_batch) -> None:
    batch = _new_cold_batch(seeded, make_batch, 8)  # 20:00, batas masuk cold storage 02:00
    plan = _plan_of(seeded, batch["batch_id"])
    assert plan["trip_date"] == "2026-12-19"
    assert plan["departure_time"].startswith("2026-12-19T21:00")
    assert not any(batch["batch_id"] in w and "batas simpan" in w for w in plan["warnings"])
