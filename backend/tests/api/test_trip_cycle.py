"""Siklus perjalanan S8: approve, reject, dispatch, penyelesaian stop, operasional, timbang ulang,
dan "Susun Ulang" (BR-05, BR-13, BR-15, BR-19, BR-25).

Data: seed (``REC-AI-101`` contoh, VEH-02, berangkat 13.00, jam simulasi 19 Des 12.00).
Titik: HUB 13.00, cold storage 13.55, pembeli 14.50, ekspor 15.35, cold storage (muat) 16.50,
pembeli 18.05, hub 18.32. ``dispatch`` pukul 12.00 memajukan semua ETA satu jam.
"""

from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core import clock
from app.models import ColdStorage, Vehicle
from tests.api.conftest import SIM_NOW, assert_br19

REC = "REC-AI-101"
BASE = "/api/ai/recommendations"
HUB_ORDER = "ORD-20261219-02"
COLD_ORDER = "ORD-20261219-03"
UNKNOWN_REASON = "Sopirnya sedang sakit"


def plans(client: TestClient) -> dict[str, dict[str, Any]]:
    response = client.get(BASE)
    assert response.status_code == 200, response.text
    return {r["recommendation_id"]: r for r in response.json()}


def order(client: TestClient, order_id: str) -> dict[str, Any]:
    return next(o for o in client.get("/api/orders").json() if o["order_id"] == order_id)


def batch(client: TestClient, number: int) -> dict[str, Any]:
    batch_id = f"BATCH-BDG-{number:03d}"
    return next(b for b in client.get("/api/batches").json() if b["batch_id"] == batch_id)


def active(client: TestClient) -> list[dict[str, Any]]:
    return [p for p in plans(client).values() if p["status"] != "DITOLAK"]


def post(client: TestClient, path: str, body: dict | None = None, status: int = 200) -> Any:
    response = client.post(path, json=body) if body is not None else client.post(path)
    assert response.status_code == status, response.text
    return response.json()


def ready(client: TestClient, order_id: str = HUB_ORDER) -> None:
    response = client.patch(
        f"/api/orders/{order_id}/status", json={"delivery_status": "SIAP_DIKIRIM"}
    )
    assert response.status_code == 200, response.text


def dispatched(client: TestClient) -> dict[str, Any]:
    post(client, f"{BASE}/{REC}/approve")
    ready(client)
    return post(client, f"{BASE}/{REC}/dispatch")


def advance(client: TestClient, hours: float) -> None:
    post(client, "/api/simulate/advance-time", {"hours": hours})


def capacity(db_session: Session) -> float:
    db_session.expire_all()
    return float(db_session.get(ColdStorage, "CS-01").capacity_used_kg)


# --- approve ---------------------------------------------------------------


def test_approve_menetapkan_pesanan_dan_batch(seeded: TestClient) -> None:
    body = post(seeded, f"{BASE}/{REC}/approve")
    assert body["status"] == "DISETUJUI" and body["cargo_held"] is False
    hub, cold = order(seeded, HUB_ORDER), order(seeded, COLD_ORDER)
    assert (hub["trip_recommendation_id"], hub["delivery_leg"]) == (REC, "OUTBOUND")
    assert (cold["trip_recommendation_id"], cold["delivery_leg"]) == (REC, "RETURN")
    assert hub["delivery_status"] == "SEDANG_DISIAPKAN"
    # Muatan batch dan batch yang habis terbawa ditandai; batch yang terpakai sebagian tidak.
    assert [batch(seeded, n)["trip_recommendation_id"] for n in (1, 2, 3, 4)] == [
        None,
        REC,
        REC,
        REC,
    ]


@pytest.mark.parametrize(
    ("first", "message"),
    [("approve", "Rencana ini sudah disetujui."), ("reject", "Rencana ini sudah ditolak.")],
)
def test_approve_dua_kali_atau_setelah_ditolak(seeded: TestClient, first, message) -> None:
    body = {"reason": UNKNOWN_REASON} if first == "reject" else None
    post(seeded, f"{BASE}/{REC}/{first}", body)
    assert post(seeded, f"{BASE}/{REC}/approve", status=400)["detail"] == message


def test_approve_tidak_dikenal(seeded: TestClient) -> None:
    post(seeded, f"{BASE}/REC-AI-999/approve", status=404)


def test_approve_jam_berangkat_lewat(seeded: TestClient) -> None:
    plans(seeded)
    clock.set_simulated_now(SIM_NOW + timedelta(hours=2))
    detail = post(seeded, f"{BASE}/{REC}/approve", status=400)["detail"]
    assert detail == "Jam berangkat sudah lewat. Susun ulang rencana ini."


def test_approve_armada_tidak_tersedia(seeded: TestClient, db_session: Session) -> None:
    db_session.get(Vehicle, "VEH-02").is_available = False
    db_session.commit()
    detail = post(seeded, f"{BASE}/{REC}/approve", status=400)["detail"]
    assert "VEH-02" in detail


def test_approve_cold_storage_tidak_cukup(seeded: TestClient, db_session: Session) -> None:
    db_session.get(ColdStorage, "CS-01").capacity_used_kg = 190
    db_session.commit()
    detail = post(seeded, f"{BASE}/{REC}/approve", status=400)["detail"]
    assert detail == "Kapasitas cold storage tidak cukup. Susun ulang rencana ini."


# --- reject ----------------------------------------------------------------


def test_reject_biaya_memilih_armada_lebih_murah(seeded: TestClient) -> None:
    body = post(seeded, f"{BASE}/{REC}/reject", {"reason": "Biaya terlalu mahal"})
    assert body["status"] == "DIREVISI_AI" and body["is_fallback_mode"] is True
    assert body["vehicle"]["vehicle_id"] == "VEH-01"
    assert body["metrics"]["total_cost"] < 505000
    assert [e["role"] for e in body["discussion_history"]] == ["HUB", "AI"]
    assert any("box termal" in w for w in body["warnings"])
    assert {t["status"] for t in body["tool_calls"]} == {"FALLBACK"}


def test_draf_hasil_revisi_tidak_ditimpa(seeded: TestClient) -> None:
    post(seeded, f"{BASE}/{REC}/reject", {"reason": "Biaya terlalu mahal"})
    post(seeded, "/api/simulate/temperature", {"storage_temp_c": 3.0})
    assert plans(seeded)[REC]["vehicle"]["vehicle_id"] == "VEH-01"
    assert len(active(seeded)) == 1


def test_reject_tanpa_alternatif_menahan_muatan(seeded: TestClient) -> None:
    body = post(seeded, f"{BASE}/{REC}/reject", {"reason": UNKNOWN_REASON})
    assert body["status"] == "DITOLAK" and body["cargo_held"] is True
    assert body["stops"], "muatan yang ditahan tetap terlihat"
    post(seeded, "/api/simulate/temperature", {"storage_temp_c": 3.0})
    advance(seeded, 1)
    assert active(seeded) == []


def test_reject_urutan_berikutnya(seeded: TestClient) -> None:
    before = [s["location_id"] for s in plans(seeded)[REC]["stops"]]
    body = post(seeded, f"{BASE}/{REC}/reject", {"reason": "Urutan pemberhentian kurang sesuai"})
    assert body["status"] == "DIREVISI_AI"
    assert [s["location_id"] for s in body["stops"]] != before


def test_reject_rencana_disetujui(seeded: TestClient) -> None:
    post(seeded, f"{BASE}/{REC}/approve")
    detail = post(seeded, f"{BASE}/{REC}/reject", {"reason": "x"}, 400)["detail"]
    assert detail == "Rencana yang sudah disetujui tidak bisa ditolak."


@pytest.mark.parametrize("reason", ["", "   ", "x" * 301])
def test_reject_alasan_tidak_valid(seeded: TestClient, reason: str) -> None:
    post(seeded, f"{BASE}/{REC}/reject", {"reason": reason}, 422)


# --- dispatch dan penyelesaian stop ----------------------------------------


def test_dispatch_mode_ketat(seeded: TestClient) -> None:
    assert post(seeded, f"{BASE}/{REC}/dispatch", status=400)["detail"] == (
        "Rencana belum disetujui."
    )
    post(seeded, f"{BASE}/{REC}/approve")
    assert post(seeded, f"{BASE}/{REC}/dispatch", status=400)["detail"] == (
        f"Masih ada pesanan muatan hub yang belum berstatus Siap Dikirim: {HUB_ORDER}."
    )


def test_dispatch_memberangkatkan_muatan_hub(seeded: TestClient, db_session: Session) -> None:
    body = dispatched(seeded)
    assert body["status"] == "BERJALAN"
    assert body["dispatched_at"] == "2026-12-19T12:00:00+08:00"
    assert [s["eta"][11:16] for s in body["stops"]][:2] == ["12:00", "12:55"]
    assert body["estimated_return_time"][11:16] == "17:32"
    assert [s["status"] for s in body["stops"]][:2] == ["SELESAI", "MENUNGGU"]
    assert order(seeded, HUB_ORDER)["delivery_status"] == "SEDANG_DIKIRIM"
    assert order(seeded, COLD_ORDER)["delivery_status"] == "SEDANG_DISIAPKAN"
    moving = batch(seeded, 2)
    assert moving["status"] == "DALAM_PENGIRIMAN_KE_COLD_STORAGE"
    assert moving["current_location"] == "DALAM_PERJALANAN"
    assert batch(seeded, 1)["current_location"] == "COLD_STORAGE"
    assert capacity(db_session) == 65.0


def test_stop_selesai_bertahap_lalu_rencana_selesai(
    seeded: TestClient, db_session: Session
) -> None:
    dispatched(seeded)
    advance(seeded, 2)  # 14.00: bongkar cold storage (12.55) dan pembeli (13.50)
    stored = batch(seeded, 2)
    assert (stored["status"], stored["current_location"]) == (
        "TERSEDIA_DI_KATALOG",
        "COLD_STORAGE",
    )
    assert stored["monitoring_phase_2_cold_storage"]["hours_in_storage"] == pytest.approx(1.08, 0.1)
    assert stored["monitoring_phase_1_outside"]["hours_outside"] == pytest.approx(2.9, 0.1)
    assert capacity(db_session) == 90.0
    hub = order(seeded, HUB_ORDER)
    assert hub["arrived_at"] == "2026-12-19T13:50:00+08:00"
    assert hub["delivery_status"] == "SEDANG_DIKIRIM"
    assert batch(seeded, 3)["current_location"] == "PEMBELI"

    advance(seeded, 6)
    plan = plans(seeded)[REC]
    assert plan["status"] == "SELESAI" and plan["completed_at"].startswith("2026-12-19T17:32")
    assert batch(seeded, 4)["status"] == "DISERAHKAN_KE_ARMADA_EKSPOR"
    assert order(seeded, COLD_ORDER)["delivery_status"] == "SEDANG_DIKIRIM"
    # Stok bebas batch yang hanya terambil sebagian tetap di cold storage.
    partial = batch(seeded, 1)
    assert (partial["current_location"], partial["available_kg"]) == ("COLD_STORAGE", 25.0)
    assert capacity(db_session) == 75.0
    for order_id in (HUB_ORDER, COLD_ORDER):
        post(seeded, f"/api/orders/{order_id}/confirm-receipt", {})
    assert batch(seeded, 3)["status"] == "HABIS_TERJUAL"
    for number in (1, 2, 3):
        assert_br19(db_session, f"BATCH-BDG-{number:03d}")


def test_evaluasi_malas_saat_get(seeded: TestClient) -> None:
    dispatched(seeded)
    clock.set_simulated_now(SIM_NOW + timedelta(hours=2))
    assert order(seeded, HUB_ORDER)["arrived_at"] == "2026-12-19T13:50:00+08:00"


# --- operasional -----------------------------------------------------------


def operations(client: TestClient, **params: str) -> dict[str, dict[str, Any]]:
    response = client.get("/api/operations", params=params)
    assert response.status_code == 200, response.text
    return {t["order_id"]: t for t in response.json()}


def test_operasional(seeded: TestClient) -> None:
    assert operations(seeded) == {}
    post(seeded, f"{BASE}/{REC}/approve")
    tasks = operations(seeded)
    assert set(tasks) == {HUB_ORDER, COLD_ORDER}
    task = tasks[HUB_ORDER]
    assert task["trip_status"] == "DISETUJUI" and task["vehicle_plate_number"] == "DK 9021 FC"
    assert task["eta"] == "2026-12-19T14:50:00+08:00" and task["arrived_at"] is None
    item = task["batch_items"][0]
    assert item["batch_id"] == "BATCH-BDG-003" and item["current_location"] == "HUB"
    assert item["expected_kg"] == 18.0 and item["is_reweighed"] is False
    assert item["trip_stop_id"] and item["trip_stop_cargo_id"]
    assert set(operations(seeded, delivery_status="SIAP_DIKIRIM")) == set()
    assert operations(seeded, trip_date="2026-12-25") == {}


def test_operasional_tetap_setelah_rencana_selesai(seeded: TestClient) -> None:
    dispatched(seeded)
    assert operations(seeded)[HUB_ORDER]["batch_items"][0]["current_location"] == (
        "DALAM_PERJALANAN"
    )
    advance(seeded, 8)
    tasks = operations(seeded, trip_recommendation_id=REC)
    assert tasks[HUB_ORDER]["trip_status"] == "SELESAI"
    assert tasks[HUB_ORDER]["batch_items"][0]["current_location"] == "PEMBELI"


# --- timbang ulang ---------------------------------------------------------


def reweigh(client: TestClient, number: int, status: int = 201, **body: Any) -> Any:
    data = {"reason": "PENYUSUTAN_ALAMI", **body}
    return post(client, f"/api/batches/BATCH-BDG-{number:03d}/reweigh", data, status)


def test_reweigh_tanpa_cargo_id_memperbarui_muatan(seeded: TestClient) -> None:
    post(seeded, f"{BASE}/{REC}/approve")
    common = {"order_id": COLD_ORDER, "recorded_location": "COLD_STORAGE"}
    first = reweigh(seeded, 1, expected_kg=15, actual_kg=14.5, **common)
    cargo_id = first["log"]["trip_stop_cargo_id"]
    assert cargo_id
    assert operations(seeded)[COLD_ORDER]["batch_items"][0]["actual_kg"] == 14.5
    reweigh(seeded, 1, expected_kg=14.5, actual_kg=14, trip_stop_cargo_id=cargo_id, **common)


def test_reweigh_setelah_dispatch(seeded: TestClient) -> None:
    dispatched(seeded)
    message = "Timbang ulang hanya bisa sebelum muatan berangkat."
    hub = reweigh(
        seeded,
        3,
        400,
        order_id=HUB_ORDER,
        recorded_location="HUB",
        expected_kg=18,
        actual_kg=17,
    )
    assert hub["detail"] == message
    cold = {"order_id": COLD_ORDER, "recorded_location": "COLD_STORAGE"}
    reweigh(seeded, 1, expected_kg=15, actual_kg=14.5, **cold)  # belum dimuat
    advance(seeded, 8)
    assert reweigh(seeded, 1, 400, expected_kg=14.5, actual_kg=14, **cold)["detail"] == message


# --- susun ulang (generate) ------------------------------------------------


def generate(client: TestClient, status: int = 201, **body: Any) -> Any:
    return post(client, f"{BASE}/generate", body, status)


def test_susun_ulang_melepas_muatan_ditahan(seeded: TestClient) -> None:
    post(seeded, f"{BASE}/{REC}/reject", {"reason": UNKNOWN_REASON})
    body = generate(seeded, replace_recommendation_id=REC, instruction="Utamakan hotel")
    assert (body["created_by"], body["trigger"]) == ("PENGELOLA", "MANUAL")
    assert body["status"] == "MENUNGGU_PERSETUJUAN" and body["is_fallback_mode"] is True
    assert body["discussion_history"][0]["role"] == "HUB"
    assert body["discussion_history"][0]["message"] == "Utamakan hotel"
    assert {HUB_ORDER, COLD_ORDER} <= set(body["order_ids"])
    old = plans(seeded)[REC]
    assert old["status"] == "DITOLAK" and old["cargo_held"] is False
    post(seeded, "/api/simulate/temperature", {"storage_temp_c": 3.0})
    assert [p["recommendation_id"] for p in active(seeded)] == [body["recommendation_id"]]


def test_susun_ulang_armada_pilihan(seeded: TestClient) -> None:
    body = generate(seeded, replace_recommendation_id=REC, vehicle_id="VEH-03")
    assert body["vehicle"]["vehicle_id"] == "VEH-03"


def test_susun_ulang_galat(seeded: TestClient) -> None:
    generate(seeded, 404, vehicle_id="VEH-99")
    generate(seeded, 404, batch_ids=["BATCH-BDG-999"])
    generate(seeded, 404, replace_recommendation_id="REC-AI-999")
    generate(seeded, 422, instruction="x" * 301)
    post(seeded, f"{BASE}/{REC}/approve")
    detail = generate(seeded, 400, batch_ids=["BATCH-BDG-002"])["detail"]
    assert detail == f"BATCH-BDG-002 sudah termasuk dalam rencana {REC}."
    assert generate(seeded, 400)["detail"] == (
        "Tidak ada muatan yang perlu diangkut untuk tanggal tersebut."
    )
    generate(seeded, 400, replace_recommendation_id=REC)


# --- demo/reset ------------------------------------------------------------


def test_reset_menampilkan_hasil_perencana(client: TestClient) -> None:
    post(client, "/api/demo/reset")
    found = plans(client)
    first = found[REC]
    assert first["vehicle"]["has_thermal_box"] is True
    assert not [w for p in found.values() for w in p["warnings"] if "terlambat" in w]
    assert first["is_fallback_mode"] is True and first["created_by"] == "SISTEM"
    post(client, f"{BASE}/{REC}/approve")


def test_susun_ulang_tidak_mengambil_muatan_draf_lain(client: TestClient) -> None:
    post(client, "/api/demo/reset")
    other = plans(client)["REC-AI-102"]
    body = generate(client, replace_recommendation_id=REC)
    assert set(body["batch_ids"]).isdisjoint(other["batch_ids"])
    assert plans(client)["REC-AI-102"]["status"] == "MENUNGGU_PERSETUJUAN"


def test_reject_jadwal_menggeser_jam_berangkat(seeded: TestClient) -> None:
    body = post(seeded, f"{BASE}/{REC}/reject", {"reason": "Jadwal berangkat tidak cocok"})
    assert body["status"] == "DIREVISI_AI" and body["departure_time"][11:16] == "14:00"


def test_reject_kapasitas_memilih_armada_lebih_besar(seeded: TestClient) -> None:
    reason = "Kapasitas kendaraan tidak sesuai"
    body = post(seeded, f"{BASE}/{REC}/reject", {"reason": reason})
    assert body["status"] == "DIREVISI_AI" and body["vehicle"]["vehicle_id"] == "VEH-03"
