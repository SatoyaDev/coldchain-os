"""Dependensi router: sesi database dengan jam simulasi yang sudah dipulihkan."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.clock_state import ensure_clock


def get_clocked_db(db: Annotated[Session, Depends(get_db)]) -> Session:
    ensure_clock(db)
    return db


Db = Annotated[Session, Depends(get_clocked_db)]
