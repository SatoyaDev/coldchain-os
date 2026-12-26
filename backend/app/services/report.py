"""Nota petani, kas kelompok, dan ringkasan dampak (BR-27). Hanya membaca.

Dasar uang: kg pada pesanan ``SELESAI`` (alokasi sudah dikurangi susut timbang ulang).
Penjualan offline tidak mencatat harga sehingga tidak masuk nilai uang.

* ``hak petani = sum ROUND_HALF_UP(kg_terjual x floor batch)`` per baris batch.
* ``surplus bruto = pendapatan - hak petani``; ``kas bersih = surplus - biaya trip SELESAI``.
* ``susut% = susut / setoran x 100``; ``susut terhindar = setoran x (baseline - susut%) / 100``.
* ``harga baseline`` = rata-rata baseline per grade, ditimbang kg terjual (kg setoran bila
  belum ada penjualan).
"""

from collections import defaultdict
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_params
from app.domain.pricing import round_half_up
from app.models import Batch
from app.models.enums import DeliveryStatus, RecommendationStatus
from app.repositories import batch as batch_repo
from app.repositories import order as order_repo
from app.repositories import trip as trip_repo
from app.schemas.report import FarmerStatementOut, ImpactSummaryOut, KasOut, StatementLineOut
from app.services.stock import kg

_ZERO = Decimal("0.00")
_NOTE = "Estimasi berdasarkan data simulasi."


def _sold_per_batch(db: Session) -> dict[str, Decimal]:
    sold: dict[str, Decimal] = defaultdict(lambda: _ZERO)
    for order in order_repo.list_all(db, delivery_status=DeliveryStatus.SELESAI):
        for item in order_repo.items_of(db, order.order_id):
            for row in order_repo.allocations_of_item(db, item.id):
                sold[row.batch_id] += kg(row.qty_kg)
    return sold


def _total(values) -> Decimal:
    return sum((kg(v) for v in values), _ZERO)


def _line(batch: Batch, sold: Decimal) -> StatementLineOut:
    return StatementLineOut(
        batch_id=batch.batch_id,
        grade=batch.grade.value,
        sold_kg=sold,
        floor_price_per_kg=batch.floor_price_per_kg,
        amount=round_half_up(sold * batch.floor_price_per_kg),
    )


def farmer_statements(db: Session, farmer_name: str | None) -> list[FarmerStatementOut]:
    sold = _sold_per_batch(db)
    by_farmer: dict[int, list[Batch]] = defaultdict(list)
    for batch in sorted(batch_repo.list_all(db), key=lambda b: b.batch_id):
        by_farmer[batch.farmer_id].append(batch)
    result = []
    for batches in by_farmer.values():
        name = batches[0].farmer.name
        if farmer_name is not None and name != farmer_name:
            continue
        lines = [_line(b, sold[b.batch_id]) for b in batches if sold.get(b.batch_id, _ZERO) > 0]
        result.append(
            FarmerStatementOut(
                farmer_name=name,
                intake_kg=_total(b.weight_kg for b in batches),
                sold_kg=_total(line.sold_kg for line in lines),
                total_shrinkage_kg=_total(b.total_shrinkage_kg for b in batches),
                farmer_payable_amount=sum(line.amount for line in lines),
                lines=lines,
                note=f"{_NOTE} Hanya penjualan online pada pesanan SELESAI.",
            )
        )
    return sorted(result, key=lambda s: s.farmer_name)


def impact_summary(db: Session) -> ImpactSummaryOut:
    impact = load_domain_params()["impact"]
    batches = batch_repo.list_all(db)
    statements = farmer_statements(db, None)
    intake = _total(b.weight_kg for b in batches)
    sold = _total(s.sold_kg for s in statements)
    shrink = _total(b.total_shrinkage_kg for b in batches)
    payable = sum(s.farmer_payable_amount for s in statements)
    revenue = sum(
        o.total_amount for o in order_repo.list_all(db, delivery_status=DeliveryStatus.SELESAI)
    )
    trips = trip_repo.list_all(db, status=RecommendationStatus.SELESAI)
    logistics = sum(t.total_cost for t in trips)
    savings = [
        t.savings_vs_separate_trips_percent
        for t in trips
        if t.savings_vs_separate_trips_percent is not None
    ]

    baseline_loss = Decimal(str(impact["baseline_food_loss_rate_percent"]["value"]))
    loss_rate = shrink / intake * 100 if intake else _ZERO
    avoided = max(intake * (baseline_loss - loss_rate) / 100, _ZERO)

    weights: dict[str, Decimal] = defaultdict(lambda: _ZERO)
    for s in statements:
        for line in s.lines:
            weights[line.grade] += line.sold_kg
    if not weights:
        for batch in batches:
            weights[batch.grade.value] += kg(batch.weight_kg)
    prices = {g: v["value"] for g, v in impact["baseline_farmer_price_per_kg"].items()}
    total_weight = sum(weights.values(), _ZERO)
    baseline_price = (
        round_half_up(sum(prices[g] * w for g, w in weights.items()) / total_weight)
        if total_weight
        else prices["A"]
    )

    surplus = revenue - payable
    net = surplus - logistics
    average = round_half_up(payable / sold) if sold else None
    return ImpactSummaryOut(
        as_of=clock.now(),
        intake_kg=intake,
        sold_kg=sold,
        total_shrinkage_kg=shrink,
        total_offline_sold_kg=_total(b.total_offline_sold_kg for b in batches),
        food_loss_rate_percent=round(float(loss_rate), 1),
        baseline_food_loss_rate_percent=float(baseline_loss),
        food_loss_avoided_kg=kg(avoided),
        gross_revenue=revenue,
        farmer_payable_total=payable,
        kas_kelompok_tani=KasOut(gross_surplus=surplus, logistics_cost_total=logistics, net=net),
        kas_per_kg_potential=round_half_up(net / sold) if sold else None,
        avg_farmer_price_per_kg=average,
        baseline_farmer_price_per_kg=baseline_price,
        farmer_price_uplift_percent=(
            round((average / baseline_price - 1) * 100, 1) if average else None
        ),
        logistics_cost_per_kg=round_half_up(logistics / sold) if sold else None,
        savings_vs_separate_trips_percent=(
            round_half_up(Decimal(sum(savings)) / len(savings)) if savings else None
        ),
        note=_NOTE,
    )
