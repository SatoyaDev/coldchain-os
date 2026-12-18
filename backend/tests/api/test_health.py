from collections.abc import Generator

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.core.config import get_settings
from app.core.database import get_db
from app.main import app


def test_health_ok_without_gemini_key(client: TestClient, monkeypatch) -> None:
    """GET /api/health mengembalikan status ok dan llm unavailable saat key kosong."""
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    try:
        response = client.get("/api/health")
    finally:
        get_settings.cache_clear()

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "database": "ok",
        "llm": "unavailable",
        "bmkg": "fallback",
    }


def test_health_llm_ok_when_key_present(client: TestClient, monkeypatch) -> None:
    """Jika GEMINI_API_KEY terisi, status llm menjadi ok tanpa memanggil API eksternal."""
    monkeypatch.setenv("GEMINI_API_KEY", "dummy-local-key")
    get_settings.cache_clear()
    try:
        response = client.get("/api/health")
    finally:
        get_settings.cache_clear()

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["database"] == "ok"
    assert data["llm"] == "ok"
    assert data["bmkg"] == "fallback"


def test_health_degraded_when_database_fails(monkeypatch) -> None:
    """Jika SELECT 1 gagal, /api/health tetap merespons 200 degraded tanpa crash."""

    class _BrokenSession:
        def execute(self, *_args, **_kwargs) -> None:
            raise OperationalError("SELECT 1", {}, Exception("connection refused"))

    def _broken_db() -> Generator[_BrokenSession, None, None]:
        yield _BrokenSession()

    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    app.dependency_overrides[get_db] = _broken_db
    try:
        with TestClient(app) as test_client:
            response = test_client.get("/api/health")
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()

    assert response.status_code == 200
    assert response.json() == {
        "status": "degraded",
        "database": "unavailable",
        "llm": "unavailable",
        "bmkg": "fallback",
    }
