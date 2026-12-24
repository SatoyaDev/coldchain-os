from collections.abc import Generator
from functools import lru_cache
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Base declarative untuk seluruh model ORM SQLAlchemy."""


def build_engine(database_url: str | None = None) -> Engine:
    """Membuat engine SQLAlchemy 2 dengan pool_pre_ping dan kompatibilitas SQLite/Postgres."""
    url = database_url or get_settings().normalized_database_url
    connect_args: dict[str, object] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    engine = create_engine(url, pool_pre_ping=True, connect_args=connect_args)
    if engine.dialect.name == "sqlite":
        event.listen(engine, "connect", _enable_sqlite_foreign_keys)
    return engine


def _enable_sqlite_foreign_keys(dbapi_connection: Any, _record: object) -> None:
    """SQLite mematikan foreign key secara bawaan (S3.1-04)."""
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


@lru_cache
def get_engine() -> Engine:
    """Mengembalikan engine default aplikasi yang dibuat secara lazy."""
    return build_engine()


@lru_cache
def get_session_factory() -> sessionmaker[Session]:
    """Mengembalikan factory sesi terikat ke engine default aplikasi."""
    return sessionmaker(autocommit=False, autoflush=False, bind=get_engine())


def get_db() -> Generator[Session, None, None]:
    """Dependency FastAPI untuk menyediakan sesi database per request."""
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()
