"""POST /api/batches (BR-01, BR-18, BR-21, BR-24)."""

from fastapi.testclient import TestClient

from tests.api.conftest import ago, batch_payload


def test_create_batch_waits_for_allocation_decision(seeded: TestClient) -> None:
    response = seeded.post("/api/batches", json=batch_payload())
    assert response.status_code == 201
    body = response.json()
    assert body["batch_id"] == "BATCH-BDG-007"
    assert body["status"] == "MENUNGGU_KEPUTUSAN_ALOKASI"
    assert body["routing_decision_status"] == "MENUNGGU_KEPUTUSAN"
    assert body["storage_route"] is None
    assert body["current_location"] == "HUB"
    assert body["category"] == "PREMIUM"
    assert body["remaining_shelf_life_hours"] == 216.0
    assert body["weight_kg"] == 40.0 and body["available_kg"] == 40.0
    assert body["floor_price_per_kg"] == 35000
    assert body["upper_bound_price_per_kg"] == 38010
    assert body["normal_price_per_kg"] == 55000
    assert body["recommended_price_per_kg"] == 55000
    assert body["flash_sale_price_per_kg"] == 44000
    assert body["hub_net_margin_per_kg"] == 15000
    assert [t["price_per_kg"] for t in body["flash_sale_schedule"]] == [35000, 38500, 44000]
    assert body["farmer_price_confirmed_at"] == "2026-12-19T12:00:00+08:00"
    assert body["intake_time"] == "2026-12-19T12:00:00+08:00"
    assert body["pickup_deadline"] is None
    assert body["monitoring_phase_1_outside"]["source"] == "STATIC_FALLBACK"
    assert body["monitoring_phase_2_cold_storage"] is None

    rec = body["routing_recommendation"]
    assert rec["recommended_route"] == "COLD_STORAGE"
    assert rec["allowed_routes"] == ["COLD_STORAGE", "LANGSUNG_JUAL"]
    assert [o["feasible"] for o in rec["options"]] == [True, False]
    assert rec["analysis_status"] == "FALLBACK"
    assert rec["summary"]
    assert "margin petani" not in rec["summary"].lower()


def test_default_normal_price_is_recommendation(seeded: TestClient) -> None:
    payload = batch_payload()
    del payload["normal_price_per_kg"]
    body = seeded.post("/api/batches", json=payload).json()
    assert body["normal_price_per_kg"] == 38010


def test_sangat_matang_is_flash_sale(seeded: TestClient) -> None:
    body = seeded.post("/api/batches", json=batch_payload(maturity_level="SANGAT_MATANG")).json()
    assert body["category"] == "FLASH_SALE"
    assert body["recommended_price_per_kg"] == 44000
    assert body["routing_recommendation"]["recommended_route"] == "LANGSUNG_JUAL"


def test_farmer_confirmation_is_mandatory(seeded: TestClient) -> None:
    payload = batch_payload()
    del payload["farmer_price_confirmed"]
    assert seeded.post("/api/batches", json=payload).status_code == 422
    refused = seeded.post("/api/batches", json=batch_payload(farmer_price_confirmed=False))
    assert refused.status_code == 400
    assert refused.json() == {"detail": "Harga belum dikonfirmasi petani."}


def test_input_validation(seeded: TestClient) -> None:
    for overrides, status in (
        ({"floor_price_per_kg": 34000}, 422),
        ({"floor_price_per_kg": 35000}, 201),
        ({"normal_price_per_kg": 30000}, 400),
        ({"export_handover_date": "2026-12-18"}, 422),
        ({"weight_kg": 0}, 422),
        ({"farmer_name": "  "}, 422),
        ({"intake_time": "2026-12-19T13:00:00+08:00"}, 422),
    ):
        response = seeded.post("/api/batches", json=batch_payload(**overrides))
        assert response.status_code == status, (overrides, response.text)
        if status != 201:
            assert isinstance(response.json()["detail"], str)


def test_intake_time_in_other_zone_is_converted(seeded: TestClient) -> None:
    body = seeded.post(
        "/api/batches", json=batch_payload(intake_time="2026-12-19T02:00:00Z")
    ).json()
    assert body["intake_time"] == "2026-12-19T10:00:00+08:00"
    assert body["monitoring_phase_1_outside"]["hours_outside"] == 2.0


def test_all_routes_infeasible(seeded: TestClient) -> None:
    body = seeded.post("/api/batches", json=batch_payload(intake_time=ago(40))).json()
    rec = body["routing_recommendation"]
    assert rec["recommended_route"] is None
    assert not any(o["feasible"] for o in rec["options"])
    assert rec["summary"]
