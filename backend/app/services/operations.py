"""``GET /api/operations``: tugas per pesanan rencana disetujui, berjalan, selesai (BR-15, BR-19).

``expected_kg`` = berat muatan saat direncanakan, ``actual_kg`` = hasil timbang terakhir.
Lokasi dihitung dari status stop: sudah dimuat tetapi belum dibongkar = dalam perjalanan.
Pesanan ``SELESAI`` tetap tampil (sub-menu *Terselesaikan*).
"""

from datetime import date

from sqlalchemy.orm import Session

from app.models import TripRecommendation
from app.models.enums import (
    BatchLocation,
    CargoAction,
    DeliveryStatus,
    RecommendationStatus,
    StopStatus,
)
from app.repositories import batch as batch_repo
from app.repositories import order as order_repo
from app.repositories import trip as trip_repo
from app.schemas.operation import BatchItemOut, OperationTaskOut

_VISIBLE = (
    RecommendationStatus.DISETUJUI,
    RecommendationStatus.BERJALAN,
    RecommendationStatus.SELESAI,
)


def _tasks(db: Session, rec: TripRecommendation) -> list[OperationTaskOut]:
    loads: dict[str, list] = {}
    unloads: dict[str, object] = {}
    for stop in trip_repo.stops_of(db, rec.recommendation_id):
        for cargo in trip_repo.cargos_of(db, stop.id):
            if not cargo.order_id:
                continue
            if cargo.action == CargoAction.LOAD:
                loads.setdefault(cargo.order_id, []).append((stop, cargo))
            else:
                unloads[cargo.order_id] = stop
    tasks = []
    for order_id, rows in loads.items():
        order = order_repo.get(db, order_id)
        if order.delivery_status == DeliveryStatus.DIBATALKAN:
            continue
        target = unloads[order_id]
        items = []
        for stop, cargo in rows:
            batch = batch_repo.get(db, cargo.batch_id)
            if target.status == StopStatus.SELESAI:
                location, detail = BatchLocation.PEMBELI, order.delivery_location.name
            elif rec.status != RecommendationStatus.DISETUJUI and stop.status == StopStatus.SELESAI:
                location = BatchLocation.DALAM_PERJALANAN
                detail = f"Dalam perjalanan ke {order.delivery_location.name}"
            else:
                location, detail = batch.current_location, stop.location.name
            items.append(
                BatchItemOut(
                    batch_id=batch.batch_id,
                    trip_stop_id=stop.id,
                    trip_stop_cargo_id=cargo.id,
                    grade=batch.grade,
                    current_location=location,
                    location_detail=detail,
                    expected_kg=cargo.qty_kg,
                    actual_kg=cargo.actual_qty_kg,
                    is_reweighed=cargo.actual_qty_kg is not None,
                )
            )
        tasks.append(
            OperationTaskOut(
                trip_recommendation_id=rec.recommendation_id,
                trip_status=rec.status,
                trip_date=rec.trip_date,
                vehicle_id=rec.vehicle_id,
                vehicle_plate_number=rec.vehicle.plate_number,
                order_id=order.order_id,
                delivery_status=order.delivery_status,
                delivery_leg=order.delivery_leg,
                recipient_name=order.recipient_name,
                recipient_phone=order.recipient_phone,
                destination_name=order.delivery_location.name,
                destination_area=order.delivery_location.area,
                eta=target.eta,
                arrived_at=order.arrived_at,
                received_at=order.received_at,
                batch_items=items,
            )
        )
    return tasks


def list_tasks(
    db: Session,
    trip_date: date | None,
    trip_recommendation_id: str | None,
    delivery_status: DeliveryStatus | None,
) -> list[OperationTaskOut]:
    found = [
        task
        for rec in trip_repo.list_all(
            db, trip_date=trip_date, recommendation_id=trip_recommendation_id
        )
        if rec.status in _VISIBLE
        for task in _tasks(db, rec)
        if delivery_status is None or task.delivery_status == delivery_status
    ]
    return sorted(found, key=lambda t: (t.trip_date, t.eta.replace(tzinfo=None), t.order_id))
