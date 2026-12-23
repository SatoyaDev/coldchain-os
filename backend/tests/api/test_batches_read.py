"""GET /api/batches (BR-22, BR-23, BR-25, BR-26)."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Batch
from tests.api.conftest import ago, get_batch

CONTRACT_KEYS = {
    "batch_id", "farmer_name", "farmer_phone", "intake_time", "weight_kg",
    "total_shrinkage_kg", "total_offline_sold_kg", "available_kg", "grade", "maturity_level",
    "maturity_percent_assumption", "production_cost_per_kg", "farmer_margin_per_kg",
    "floor_price_per_kg", "upper_bound_price_per_kg", "normal_price_per_kg",
    "flash_sale_price_per_kg", "recommended_price_per_kg", "price_source",
    "flash_sale_schedule", "farmer_price_confirmed_at", "farmer_price_confirmation_notes",
    "estimated_logistics_and_storage_cost_per_kg", "hub_net_margin_per_kg", "is_at_floor_price",
    "storage_route", "routing_note", "current_location", "trip_recommendation_id",
    "monitoring_phase_1_outside", "monitoring_phase_2_cold_storage",
    "remaining_shelf_life_hours", "category", "status", "routing_decision_status",
    "routing_decision_reason", "routing_decided_at", "export_handover_date", "pickup_deadline",
    "is_sellable", "sellable_until", "routing_recommendation", "hub_advisory",
    "hub_advisory_message",
}  # fmt: skip


def test_shape_order_and_filters(seeded: TestClient, make_batch) -> None:
    make_batch(intake_time=ago(1))
    batches = seeded.get("/api/batches").json()
    assert set(batches[0]) == CONTRACT_KEYS
    times = [b["intake_time"] for b in batches]
    assert times == sorted(times, reverse=True)

    cold = seeded.get("/api/batches", params={"current_location": "COLD_STORAGE"}).json()
    assert {b["batch_id"] for b in cold} == {"BATCH-BDG-001", "BATCH-BDG-005"}
    flash = seeded.get("/api/batches", params={"category": "FLASH_SALE"}).json()
    assert {b["batch_id"] for b in flash} == {"BATCH-BDG-003"}
    waiting = seeded.get("/api/batches", params={"status": "MENUNGGU_LOGISTIK"}).json()
    assert [b["batch_id"] for b in waiting] == ["BATCH-BDG-002"]
    assert seeded.get("/api/batches", params={"status": "X"}).status_code == 422


def test_computed_fields_on_seed(seeded: TestClient) -> None:
    cold = get_batch(seeded, "BATCH-BDG-001")
    assert cold["is_sellable"] is True and cold["sellable_until"] is not None
    assert cold["pickup_deadline"] is None
    assert cold["monitoring_phase_2_cold_storage"]["storage_temp_c"] == 2.0

    # Premium di suhu hub tidak lolos H+2 (BR-26).
    hub = get_batch(seeded, "BATCH-BDG-002")
    assert hub["is_sellable"] is False
    assert hub["pickup_deadline"] == "2026-12-19T16:00:00+08:00"

    export = get_batch(seeded, "BATCH-BDG-004")
    assert export["remaining_shelf_life_hours"] is None
    assert export["is_sellable"] is True and export["sellable_until"] is None
    assert export["pickup_deadline"] == "2026-12-20T08:15:00+08:00"


def test_transit_loss_is_subtracted_once(seeded: TestClient, make_batch) -> None:
    # Sisa 72 - 6 jam * 5,97 = 36,2: layak (36,2-8 >= 24); dipotong dua kali akan gagal.
    batch = make_batch("LANGSUNG_JUAL", maturity_level="SANGAT_MATANG", intake_time=ago(6))
    assert 32 < batch["remaining_shelf_life_hours"] < 40
    assert batch["is_sellable"] is True


def test_export_rule_has_no_transit_loss_and_no_lead_time(seeded: TestClient, make_batch) -> None:
    # Sisa saat serah (20 Des 10.00) sekitar 28 jam: >= 24, tetapi < 24 + 8.
    batch = make_batch(
        "EKSPOR",
        maturity_level="SIAP_EKSPOR",
        intake_time=ago(13.5),
        export_handover_date="2026-12-20",
    )
    assert batch["is_sellable"] is True


def test_hub_advisory_at_exact_limit(seeded: TestClient, make_batch) -> None:
    due = make_batch("LANGSUNG_JUAL", maturity_level="SANGAT_MATANG", intake_time=ago(4))
    early = make_batch("LANGSUNG_JUAL", maturity_level="SANGAT_MATANG", intake_time=ago(3.9))
    assert due["hub_advisory"] == "SEGERA_PINDAH_COLD_STORAGE"
    assert due["hub_advisory_message"]
    assert early["hub_advisory"] is None and early["hub_advisory_message"] is None


def test_flash_tier_does_not_depend_on_stored_order(
    seeded: TestClient, make_batch, db_session: Session
) -> None:
    batch = make_batch("LANGSUNG_JUAL", maturity_level="SANGAT_MATANG", intake_time=ago(6))
    row = db_session.get(Batch, batch["batch_id"])
    row.flash_sale_schedule = list(reversed(row.flash_sale_schedule))
    db_session.commit()
    seeded.post("/api/simulate/advance-time", json={"hours": 0.01})
    assert get_batch(seeded, batch["batch_id"])["flash_sale_price_per_kg"] == 38500


def test_updated_at_never_uses_database_clock() -> None:
    for model in (Batch,):
        column = model.__table__.c.updated_at
        assert column.onupdate is None and column.server_default is None
