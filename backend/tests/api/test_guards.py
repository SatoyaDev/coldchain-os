"""Guard endpoint dari audit S2-S5 (5A, 7A, 9B) dan validasi masukan (S5-08)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Batch
from app.models.enums import BatchLocation, BatchStatus
from tests.api.conftest import batch_payload


def _set(db: Session, batch_id: str, **values: object) -> None:
    batch = db.get(Batch, batch_id)
    for name, value in values.items():
        setattr(batch, name, value)
    db.commit()


def _price(client: TestClient, batch_id: str):
    return client.patch(
        f"/api/batches/{batch_id}/price",
        json={"price_per_kg": 50000, "farmer_price_confirmed": True},
    )


@pytest.mark.parametrize(
    "values",
    [
        {"status": BatchStatus.MENUNGGU_KEPUTUSAN_ALOKASI},
        {"status": BatchStatus.HABIS_TERJUAL},
        {"current_location": BatchLocation.PEMBELI},
        {"current_location": BatchLocation.ARMADA_EKSPOR},
    ],
)
def test_price_change_is_rejected(seeded: TestClient, db_session: Session, values) -> None:
    _set(db_session, "BATCH-BDG-001", **values)
    response = _price(seeded, "BATCH-BDG-001")
    assert response.status_code == 400 and response.json()["detail"]
    db_session.expire_all()
    assert db_session.get(Batch, "BATCH-BDG-001").recommended_price_per_kg == 55000


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (BatchStatus.TERSEDIA_DI_KATALOG, 200),
        (BatchStatus.MENUNGGU_LOGISTIK, 200),
        (BatchStatus.MENUNGGU_KEPUTUSAN_ALOKASI, 400),
        (BatchStatus.DIALOKASIKAN_EKSPOR, 400),
        (BatchStatus.HABIS_TERJUAL, 400),
    ],
)
def test_offline_sale_status_guard(
    seeded: TestClient, db_session: Session, status: BatchStatus, expected: int
) -> None:
    _set(db_session, "BATCH-BDG-002", status=status)
    response = seeded.post("/api/batches/BATCH-BDG-002/offline-sale", json={"qty_kg": 1})
    assert response.status_code == expected, response.text


def test_demo_reset_can_be_disabled(seeded: TestClient, monkeypatch) -> None:
    monkeypatch.setenv("ENABLE_DEMO_RESET", "false")
    get_settings.cache_clear()
    try:
        response = seeded.post("/api/demo/reset")
    finally:
        get_settings.cache_clear()
    assert response.status_code == 403
    assert response.json() == {"detail": "Reset data demo dinonaktifkan di server ini."}
    assert len(seeded.get("/api/batches").json()) > 0


@pytest.mark.parametrize(
    "patch",
    [
        {"farmer_phone": "tidak ada"},
        {"weight_kg": 10.123},
        {"intake_time": "2026-12-19T09:00:00"},
    ],
)
def test_batch_input_is_rejected_with_422(seeded: TestClient, patch) -> None:
    response = seeded.post("/api/batches", json=batch_payload(**patch))
    assert response.status_code == 422, response.text


def test_weight_precision_applies_to_sale_and_reweigh(seeded: TestClient) -> None:
    sale = seeded.post("/api/batches/BATCH-BDG-002/offline-sale", json={"qty_kg": 1.005})
    assert sale.status_code == 422
    reweigh = seeded.post(
        "/api/batches/BATCH-BDG-002/reweigh",
        json={
            "recorded_location": "HUB",
            "expected_kg": 10.0,
            "actual_kg": 9.995,
            "reason": "PENYUSUTAN_ALAMI",
        },
    )
    assert reweigh.status_code == 422
