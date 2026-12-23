from collections.abc import Generator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app import models as _models  # noqa: F401 - pastikan seluruh model terdaftar pada Base.metadata
from app.core import clock
from app.core.database import Base, get_db
from app.main import app
from app.services import weather


@pytest.fixture
def db_session() -> Generator[Session, None, None]:
    """Menyediakan sesi SQLite in-memory yang terisolasi untuk setiap pengujian."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection: object, _connection_record: object) -> None:
        cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient, None, None]:
    """Menyediakan TestClient FastAPI dengan dependency database yang dioverride."""

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def reset_simulated_clock() -> Generator[None, None, None]:
    """Memastikan override jam simulasi selalu dibersihkan setelah setiap tes."""
    clock.reset()
    yield
    clock.reset()


@pytest.fixture(autouse=True)
def block_bmkg_network(monkeypatch: pytest.MonkeyPatch) -> Generator[None, None, None]:
    """Tes tidak boleh menyentuh jaringan: BMKG selalu gagal kecuali tes menggantinya (S5)."""

    def _refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("jaringan diblokir saat tes", request=request)

    weather.clear_cache()
    monkeypatch.setattr(
        weather,
        "_build_client",
        lambda timeout: httpx.Client(transport=httpx.MockTransport(_refuse)),
    )
    yield
    weather.clear_cache()
