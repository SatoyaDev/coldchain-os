"""``POST /api/demo/reset``: hapus semua tabel, setel jam awal, lalu seed ulang."""

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (mendaftarkan semua tabel pada Base.metadata)
from app.core import clock
from app.core.database import Base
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
    request_auto_plan(db, "MANUAL")
    db.commit()
