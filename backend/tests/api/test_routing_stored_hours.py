"""Proyeksi rute memakai sisa umur tersimpan, bukan hitung ulang dari suhu saat ini (BR-06)."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Batch
from app.repositories import master as master_repo
from app.services import routing_recommendation
from tests.api.conftest import SIM_NOW


def test_projection_starts_from_stored_remaining_hours(
    seeded: TestClient, db_session: Session
) -> None:
    batch = db_session.get(Batch, "BATCH-BDG-006")
    cold_storage = master_repo.cold_storage(db_session)
    now = SIM_NOW

    def _cold_storage_hours() -> float:
        result = routing_recommendation.compute(batch, cold_storage, 21.5, now)
        option = next(o for o in result.options if o.route.value == "COLD_STORAGE")
        return option.projected_remaining_hours_at_sale

    fresh = _cold_storage_hours()
    batch.remaining_shelf_life_hours -= 50
    assert abs((fresh - _cold_storage_hours()) - 50) < 0.01
