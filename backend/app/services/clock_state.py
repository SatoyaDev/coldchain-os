"""Pemulihan jam simulasi setelah server restart (kontrak §1: "sekarang" = ``clock.now()``).

Rumus: ``jam = max(simulation.initial_simulated_now, max(batches.updated_at))``. Semua
penulisan ``updated_at`` memakai jam simulasi (tidak pernah jam database), sehingga nilai
terbesarnya adalah jam simulasi terakhir. Hanya benar untuk satu worker.
"""

from datetime import datetime

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_params
from app.repositories import batch as batch_repo


def initial_simulated_now() -> datetime:
    """Jam awal demo dari YAML ``simulation.initial_simulated_now``."""
    raw = load_domain_params()["simulation"]["initial_simulated_now"]
    return clock.to_wita(datetime.fromisoformat(raw))


def ensure_clock(db: Session) -> None:
    """Menyetel jam simulasi sekali bila belum disetel."""
    if clock.is_simulated():
        return
    candidates = [initial_simulated_now()]
    candidates += [clock.to_wita(value) for value in batch_repo.all_updated_at(db)]
    clock.set_simulated_now(max(candidates))
