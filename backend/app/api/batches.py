"""Endpoint batch (kontrak §6.2). Router tipis; logika di ``app/services``."""

from fastapi import APIRouter

from app.api.deps import Db
from app.models.enums import BatchLocation, BatchStatus, ProductCategory
from app.schemas.batch import (
    BatchCreateIn,
    BatchOut,
    OfflineSaleIn,
    PricePreviewIn,
    PricePreviewOut,
    PriceUpdateIn,
    ReweighIn,
    ReweighOut,
    RoutingDecisionsIn,
    WeightLogOut,
)
from app.services import (
    batch,
    offline_sale,
    pricing_preview,
    reweigh,
    routing_decision,
    trip_progress,
)

router = APIRouter(prefix="/batches", tags=["batches"])


@router.get("", response_model=list[BatchOut])
def get_batches(
    db: Db,
    category: ProductCategory | None = None,
    status: BatchStatus | None = None,
    current_location: BatchLocation | None = None,
):
    """Daftar batch, terbaru dulu (BR-22, BR-23, BR-25)."""
    trip_progress.settle_due(db)
    return batch.list_batches(db, category, status, current_location)


@router.post("/price-preview", response_model=PricePreviewOut)
def price_preview(data: PricePreviewIn):
    """Rekomendasi harga tanpa menyimpan (BR-18)."""
    return pricing_preview.preview(data)


@router.post("", response_model=BatchOut, status_code=201)
def create_batch(db: Db, data: BatchCreateIn):
    """Setoran baru menunggu keputusan alokasi (BR-24)."""
    return batch.create_batch(db, data)


@router.post("/routing-decisions", response_model=list[BatchOut])
def routing_decisions(db: Db, data: RoutingDecisionsIn):
    """Keputusan rute pengelola (BR-24)."""
    return routing_decision.decide(db, data.decisions)


@router.patch("/{batch_id}/price", response_model=BatchOut)
def update_price(db: Db, batch_id: str, data: PriceUpdateIn):
    """Harga manual (BR-01, BR-21)."""
    return batch.update_price(db, batch_id, data)


@router.post("/{batch_id}/offline-sale", response_model=BatchOut)
def sell_offline(db: Db, batch_id: str, data: OfflineSaleIn):
    """Penjualan offline (BR-22)."""
    return offline_sale.sell(db, batch_id, data)


@router.post("/{batch_id}/reweigh", response_model=ReweighOut, status_code=201)
def reweigh_batch(db: Db, batch_id: str, data: ReweighIn):
    """Timbang ulang (BR-19)."""
    return reweigh.reweigh(db, batch_id, data)


@router.get("/{batch_id}/weight-logs", response_model=list[WeightLogOut])
def get_weight_logs(db: Db, batch_id: str):
    """Riwayat timbang ulang."""
    return reweigh.weight_logs(db, batch_id)
