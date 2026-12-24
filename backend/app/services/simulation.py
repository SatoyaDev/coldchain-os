"""Simulator suhu dan waktu (BR-06, BR-16).

Perubahan suhu berlaku untuk waktu sesudahnya: sisa umur yang sudah lewat tidak dihitung
ulang. ``advance-time`` mengurangi sisa umur tiap batch sesuai lokasinya. Penyelesaian stop
rencana ``BERJALAN`` menyusul di S8.
"""

from datetime import timedelta

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_params
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.schemas.batch import BatchOut
from app.services.backfill import backfill_preorders
from app.services.batch import list_batches
from app.services.errors import InputError, NotFoundError
from app.services.locking import serialized
from app.services.planning import request_auto_plan
from app.services.shelf_state import advance
from app.services.weather import get_weather

# Rentang masukan dari kontrak §6.1 (validasi API, bukan parameter domain).
MIN_TEMP_C, MAX_TEMP_C = -5.0, 40.0


def set_temperature(db: Session, temp_c: float) -> list[BatchOut]:
    if not MIN_TEMP_C <= temp_c <= MAX_TEMP_C:
        raise InputError("Suhu harus antara -5 dan 40 °C.")
    cs = master_repo.cold_storage(db)
    if cs is None:
        raise NotFoundError("Data cold storage belum tersedia.")
    cs.current_temp_c = temp_c
    db.commit()
    return list_batches(db, None, None, None)


@serialized
def advance_time(db: Session, hours: float) -> list[BatchOut]:
    limit = load_domain_params()["simulation"]["advance_time_max_hours"]
    if not 0 < hours <= limit:
        raise InputError(f"Jam harus lebih dari 0 dan paling banyak {limit}.")
    start = clock.now()
    ambient = get_weather(start).temperature_c
    batches = batch_repo.list_all(db)
    for batch in batches:
        advance(batch, hours, ambient)
    target = start + timedelta(hours=hours)
    for batch in batches:
        batch.updated_at = target
    clock.set_simulated_now(target)
    try:
        db.flush()
        backfill_preorders(db)
        request_auto_plan(db, "WAKTU")
        db.commit()
    except Exception:
        clock.set_simulated_now(start)
        raise
    return list_batches(db, None, None, None)
