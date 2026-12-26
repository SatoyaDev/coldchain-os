"""Penjualan offline stok bebas di hub (BR-19, BR-22).

``available -= qty`` dan ``total_offline_sold += qty``. ``notes`` diterima tetapi tidak
disimpan (belum ada kolom), jadi tidak dipantulkan di respons.
"""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.domain.errors import DomainRuleError
from app.models.enums import BatchLocation, BatchStatus
from app.repositories import batch as batch_repo
from app.schemas.batch import BatchOut, OfflineSaleIn
from app.services.batch import require_batch, views
from app.services.locking import serialized
from app.services.planning import request_auto_plan
from app.services.stock import kg

_SELLABLE_STATUSES = (BatchStatus.TERSEDIA_DI_KATALOG, BatchStatus.MENUNGGU_LOGISTIK)


@serialized
def sell(db: Session, batch_id: str, data: OfflineSaleIn) -> BatchOut:
    batch = require_batch(db, batch_id, for_update=True)
    if batch.current_location != BatchLocation.HUB:
        raise DomainRuleError("Penjualan offline hanya untuk stok yang masih di hub.")
    if batch.status not in _SELLABLE_STATUSES:
        raise DomainRuleError(
            "Penjualan offline hanya untuk batch di katalog atau menunggu logistik."
        )
    if batch.trip_recommendation_id is not None:
        raise DomainRuleError("Batch sudah masuk rencana pengiriman.")
    qty = kg(data.qty_kg)
    if qty > kg(batch.available_kg):
        raise DomainRuleError("Jumlah melebihi stok bebas.")
    batch.available_kg = kg(batch.available_kg) - qty
    batch.total_offline_sold_kg = kg(batch.total_offline_sold_kg) + qty
    if batch.available_kg == Decimal("0") and not batch_repo.has_active_allocation(db, batch_id):
        batch.status = BatchStatus.HABIS_TERJUAL
    batch.updated_at = clock.now()
    request_auto_plan(db, "ALOKASI_BATCH")
    db.commit()
    return views(db, [batch])[0]
