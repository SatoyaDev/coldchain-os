from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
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
    return create_engine(url, pool_pre_ping=True, connect_args=connect_args)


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
