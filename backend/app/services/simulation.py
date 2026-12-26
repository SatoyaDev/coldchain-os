"""Simulator suhu dan waktu (BR-06, BR-16).

Perubahan suhu berlaku untuk waktu sesudahnya: sisa umur yang sudah lewat tidak dihitung
ulang. ``advance-time`` mengurangi sisa umur tiap batch sesuai lokasinya, dipotong per ETA stop
rencana ``BERJALAN``: waktu sebelum stop memakai lokasi lama, sesudahnya lokasi baru.
"""

from datetime import timedelta

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_params
from app.models.enums import BatchLocation
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.schemas.batch import BatchOut
from app.services import trip_progress
from app.services.backfill import backfill_preorders
from app.services.batch import list_batches
from app.services.errors import InputError, NotFoundError
from app.services.locking import serialized
from app.services.planning import request_auto_plan
from app.services.shelf_state import advance
from app.services.weather import get_weather

# Batch yang masih dipantau umurnya; yang sudah di pembeli atau armada tidak disentuh lagi.
_TRACKED = (BatchLocation.HUB, BatchLocation.DALAM_PERJALANAN, BatchLocation.COLD_STORAGE)


@serialized
def set_temperature(db: Session, temp_c: float) -> list[BatchOut]:
    """Mengubah suhu cold storage lalu menyusun ulang draf rencana (BR-06, BR-25)."""
    cfg = load_domain_params()["simulation"]
    low, high = cfg["storage_temp_min_c"], cfg["storage_temp_max_c"]
    if not low <= temp_c <= high:
        raise InputError(f"Suhu harus antara {low:g} dan {high:g} °C.")
    cs = master_repo.cold_storage(db)
    if cs is None:
        raise NotFoundError("Data cold storage belum tersedia.")
    cs.current_temp_c = temp_c
    db.flush()
    request_auto_plan(db, "WAKTU")
    db.commit()
    return list_batches(db, None, None, None)


@serialized
def advance_time(db: Session, hours: float) -> list[BatchOut]:
    limit = load_domain_params()["simulation"]["advance_time_max_hours"]
    if not 0 < hours <= limit:
        raise InputError(f"Jam harus lebih dari 0 dan paling banyak {limit}.")
    start = clock.now()
    ambient = get_weather(start).temperature_c
    target = start + timedelta(hours=hours)
    batches = batch_repo.list_all(db)
    marks = sorted({t for t in trip_progress.pending_etas(db) if start < t < target} | {target})
    try:
        trip_progress.settle(db)
        previous = start
        for mark in marks:
            elapsed = (mark - previous).total_seconds() / 3600
            for batch in batches:
                advance(batch, elapsed, ambient)
                if batch.current_location in _TRACKED:
                    batch.updated_at = mark
            clock.set_simulated_now(mark)
            db.flush()
            trip_progress.settle(db)
            previous = mark
        backfill_preorders(db)
        request_auto_plan(db, "WAKTU")
        db.commit()
    except Exception:
        db.rollback()
        clock.set_simulated_now(start)
        raise
    return list_batches(db, None, None, None)
