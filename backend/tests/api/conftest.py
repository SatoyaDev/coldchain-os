"""Fixture dan pembantu bersama untuk tes API S4/S5 (jam simulasi 19 Des 2026 12.00 WITA)."""

from collections.abc import Callable
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import to_wita
from app.models import Batch, OrderItemAllocation
from app.seed import seed

SIM_NOW = to_wita(datetime.fromisoformat("2026-12-19T12:00:00+08:00"))
# Laju kuras per jam di suhu hub fallback 21,5 °C (Q10 = 2,5; referensi 2 °C).
HUB_RATE = 2.5**1.95


def ago(hours: float) -> str:
    return (SIM_NOW - timedelta(hours=hours)).isoformat()


@pytest.fixture
def seeded(client: TestClient, db_session: Session) -> TestClient:
    seed(db_session)
    return client


def batch_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "farmer_name": "I Wayan Sudarma",
        "farmer_phone": "081200000101",
        "weight_kg": 40.0,
        "grade": "A",
        "maturity_level": "CUKUP_MATANG",
        "production_cost_per_kg": 28000,
        "farmer_margin_per_kg": 7000,
        "normal_price_per_kg": 55000,
        "farmer_price_confirmed": True,
    }
    payload.update(overrides)
    return payload


@pytest.fixture
def make_batch(seeded: TestClient) -> Callable[..., dict[str, Any]]:
    def _make(route: str | None = None, **overrides: Any) -> dict[str, Any]:
        response = seeded.post("/api/batches", json=batch_payload(**overrides))
        assert response.status_code == 201, response.text
        body = response.json()
        if route is None:
            return body
        decided = seeded.post(
            "/api/batches/routing-decisions",
            json={"decisions": [{"batch_id": body["batch_id"], "route": route}]},
        )
        assert decided.status_code == 200, decided.text
        return decided.json()[0]

    return _make


def get_batch(client: TestClient, batch_id: str) -> dict[str, Any]:
    response = client.get("/api/batches")
    assert response.status_code == 200, response.text
    return next(b for b in response.json() if b["batch_id"] == batch_id)


def assert_br19(db_session: Session, batch_id: str) -> None:
    """Invarian BR-19: berat = bebas + semua alokasi + susut + terjual offline."""
    db_session.expire_all()
    batch = db_session.get(Batch, batch_id)
    rows = db_session.execute(
        select(OrderItemAllocation).where(OrderItemAllocation.batch_id == batch_id)
    ).scalars()
    total = batch.available_kg + batch.total_shrinkage_kg + batch.total_offline_sold_kg
    total += sum((row.qty_kg for row in rows), Decimal("0.00"))
    assert total.quantize(Decimal("0.01")) == batch.weight_kg.quantize(Decimal("0.01"))
