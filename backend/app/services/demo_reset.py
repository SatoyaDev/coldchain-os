"""``POST /api/demo/reset``: hapus semua tabel, seed ulang, setel jam awal, lalu susun rencana.

Rencana contoh dari seed diganti hasil perencana (BR-25), sehingga angka yang tampil di demo
sama dengan yang dihitung ``app/domain/routing.py``.
"""

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (mendaftarkan semua tabel pada Base.metadata)
from app.core import clock
from app.core.database import Base
from app.repositories import trip as trip_repo
from app.seed import seed
from app.services import weather
from app.services.clock_state import initial_simulated_now
from app.services.locking import serialized
from app.services.planning import request_auto_plan


@serialized
def reset_demo(db: Session) -> None:
    """Satu transaksi: ``seed`` yang melakukan commit."""
    for table in reversed(Base.metadata.sorted_tables):
        db.execute(delete(table))
    db.expunge_all()
    weather.clear_cache()
    seed(db)
    clock.set_simulated_now(initial_simulated_now())
    for rec in trip_repo.list_all(db):
        trip_repo.clear_route(db, rec.recommendation_id)
        db.delete(rec)
    db.flush()
    request_auto_plan(db, "ALOKASI_BATCH")
    db.commit()
