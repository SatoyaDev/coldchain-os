"""POST /api/batches/routing-decisions (BR-24)."""

from fastapi.testclient import TestClient

from tests.api.conftest import ago, get_batch

URL = "/api/batches/routing-decisions"


def decide(client: TestClient, *pairs: tuple[str, str], **extra):
    return client.post(
        URL, json={"decisions": [{"batch_id": b, "route": r, **extra} for b, r in pairs]}
    )


def test_three_routes(seeded: TestClient, make_batch) -> None:
    cold = make_batch("COLD_STORAGE")
    assert cold["status"] == "MENUNGGU_LOGISTIK"
    assert cold["routing_decision_status"] == "DISETUJUI"
    assert cold["routing_decided_at"] == "2026-12-19T12:00:00+08:00"

    direct = make_batch("LANGSUNG_JUAL", maturity_level="SANGAT_MATANG")
    assert direct["status"] == "TERSEDIA_DI_KATALOG"
    assert direct["storage_route"] == "LANGSUNG_JUAL" and direct["current_location"] == "HUB"

    export = make_batch("EKSPOR", maturity_level="SIAP_EKSPOR")
    assert export["status"] == "DIALOKASIKAN_EKSPOR"
    assert export["routing_decision_status"] == "DIUBAH"  # rekomendasinya COLD_STORAGE
    assert export["category"] is None and export["flash_sale_schedule"] is None
    assert export["remaining_shelf_life_hours"] is None
    assert export["farmer_price_confirmed_at"] is not None


def test_redecision_from_export_rebuilds_schedule(seeded: TestClient, make_batch) -> None:
    batch = make_batch("EKSPOR", maturity_level="SIAP_EKSPOR")
    body = decide(seeded, (batch["batch_id"], "COLD_STORAGE")).json()[0]
    assert body["category"] == "PREMIUM"
    assert len(body["flash_sale_schedule"]) == 3
    assert body["remaining_shelf_life_hours"] == 240.0


def test_reason_is_stored(seeded: TestClient, make_batch) -> None:
    batch = make_batch()
    body = decide(seeded, (batch["batch_id"], "COLD_STORAGE"), reason="Ada pembeli.").json()[0]
    assert body["routing_decision_reason"] == "Ada pembeli."
    too_long = decide(seeded, (batch["batch_id"], "COLD_STORAGE"), reason="x" * 301)
    assert too_long.status_code == 422


def test_all_or_nothing(seeded: TestClient, make_batch) -> None:
    good = make_batch()
    bad = make_batch()
    response = decide(
        seeded, (good["batch_id"], "COLD_STORAGE"), (bad["batch_id"], "LANGSUNG_JUAL")
    )
    assert response.status_code == 400
    assert response.json()["detail"].startswith("Rute tidak aman: ")
    assert get_batch(seeded, good["batch_id"])["status"] == "MENUNGGU_KEPUTUSAN_ALOKASI"


def test_errors(seeded: TestClient, make_batch) -> None:
    ripe = make_batch(maturity_level="SANGAT_MATANG")
    not_allowed = decide(seeded, (ripe["batch_id"], "EKSPOR"))
    assert not_allowed.json() == {"detail": "Rute tidak diizinkan untuk tingkat kematangan ini."}
    assert decide(seeded, ("BATCH-X", "EKSPOR")).status_code == 404
    twice = decide(seeded, (ripe["batch_id"], "LANGSUNG_JUAL"), (ripe["batch_id"], "COLD_STORAGE"))
    assert twice.status_code == 422
    assert seeded.post(URL, json={"decisions": []}).status_code == 422


def test_redecision_blocked(seeded: TestClient) -> None:
    expected = {
        "detail": "Batch tidak dapat dialihkan: masih ada pesanan aktif atau sudah masuk rencana."
    }
    in_cold_storage = decide(seeded, ("BATCH-BDG-001", "COLD_STORAGE"))
    active_order = decide(seeded, ("BATCH-BDG-003", "COLD_STORAGE"))
    assert in_cold_storage.status_code == active_order.status_code == 400
    assert in_cold_storage.json() == active_order.json() == expected


def test_no_feasible_route_cannot_be_chosen(seeded: TestClient, make_batch) -> None:
    batch = make_batch(intake_time=ago(40))
    assert batch["routing_recommendation"]["recommended_route"] is None
    for route in ("COLD_STORAGE", "LANGSUNG_JUAL"):
        assert decide(seeded, (batch["batch_id"], route)).status_code == 400


def test_feasibility_uses_current_time(seeded: TestClient, make_batch) -> None:
    batch = make_batch()
    seeded.post("/api/simulate/advance-time", json={"hours": 40})
    assert decide(seeded, (batch["batch_id"], "COLD_STORAGE")).status_code == 400
    stored = get_batch(seeded, batch["batch_id"])["routing_recommendation"]
    assert stored["recommended_route"] == "COLD_STORAGE"  # jejak rekomendasi tidak berubah
