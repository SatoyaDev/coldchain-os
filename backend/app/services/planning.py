"""Rencana pengiriman otomatis (BR-25, BR-12, BR-13, BR-20, BR-23).

Dipanggil setelah keputusan alokasi, perubahan pesanan atau stok, ``advance-time``, dan
``demo/reset``. Pemanggil yang ``commit``.

**Muatan yang direncanakan** (belum ada di rencana aktif):

* batch ``MENUNGGU_LOGISTIK`` di hub -> cold storage;
* batch ``DIALOKASIKAN_EKSPOR`` di hub -> titik serah ekspor;
* pesanan ``SEDANG_DISIAPKAN``/``SIAP_DIKIRIM`` yang teralokasi penuh (BR-20).

Masuk rencana bila ``pickup_deadline <= sekarang + planning_horizon_hours``;
``trip_date = max(hari ini, tanggal(pickup_deadline))``.

**Draf sistem** (``MENUNGGU_PERSETUJUAN``) disusun ulang hanya bila isinya berubah, armadanya
tidak bebas lagi, atau jam berangkatnya sudah lewat. Rencana yang sudah disetujui tidak diubah.
**Draf beku** (``DIREVISI_AI`` atau dibuat pengelola) tidak menerima muatan baru dan hanya
disusun ulang bila sudah tidak berlaku. **Muatan ditahan** (rencana ditolak pengelola,
``holds_cargo``) tidak direncanakan otomatis sampai "Susun Ulang".

**Kapasitas cold storage**: ``sisa = total - terpakai - sudah dipesan di rencana``. Batch yang
tidak muat masuk ``unassigned_items``; terpakai + dipesan >= batas YAML -> peringatan.

Angka rute dan biaya murni dari ``app/domain/routing.py``; belum ada LLM
(``is_fallback_mode: true`` sampai S8).
"""

import time
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core import clock
from app.core.params import load_domain_config, load_domain_params, load_route_matrix
from app.domain import routing
from app.domain.allocation import (
    default_export_handover_date,
    export_blockers,
    export_handover_datetime,
    pickup_deadline_to_buyer,
    pickup_deadline_to_cold_storage,
    pickup_deadline_to_export,
)
from app.domain.pricing import format_rupiah
from app.domain.shelf_life import decay_rate, hours_between, project_remaining
from app.models import AiToolLog, ColdStorage, TripRecommendation, TripStop, TripStopCargo
from app.models.enums import (
    BatchLocation,
    BatchStatus,
    CargoAction,
    CargoType,
    DeliveryStatus,
    LocationType,
    RecommendationCreatedBy,
    RecommendationStatus,
    RecommendationTrigger,
    StorageRoute,
    ToolCallStatus,
)
from app.repositories import batch as batch_repo
from app.repositories import master as master_repo
from app.repositories import order as order_repo
from app.repositories import trip as trip_repo
from app.services.backfill import shortage
from app.services.cold_storage import capacity_warning
from app.services.shelf_state import current_remaining
from app.services.stock import kg
from app.services.weather import get_weather

_EDITABLE = (RecommendationStatus.MENUNGGU_PERSETUJUAN, RecommendationStatus.DIREVISI_AI)
_COMMITTED = (RecommendationStatus.DISETUJUI, RecommendationStatus.BERJALAN)
QUICK_REJECT = [
    "Biaya terlalu mahal",
    "Jadwal berangkat tidak cocok",
    "Urutan pemberhentian kurang sesuai",
    "Kapasitas atau jenis kendaraan kurang sesuai",
]

Key = tuple[str, str]  # ("BATCH" | "ORDER", id)
Lots = tuple[tuple[str, Decimal], ...]


@dataclass(frozen=True)
class Candidate:
    """Muatan yang menunggu diangkut: ``job`` atau alasan belum bisa (``blocked``)."""

    deadline: datetime
    job: routing.Job | None = None
    blocked: routing.Unassigned | None = None


@dataclass
class _Capacity:
    storage: ColdStorage
    booked: Decimal = field(default_factory=lambda: Decimal("0"))

    @property
    def free(self) -> Decimal:
        used = kg(self.storage.capacity_used_kg)
        return max(kg(self.storage.capacity_total_kg) - used - self.booked, Decimal("0"))


def _location_id(kind: LocationType) -> str:
    matrix = load_route_matrix()
    return next(x["location_id"] for x in matrix["locations"] if x["location_type"] == kind)


def _travel(origin: str, destination: str) -> tuple[int, int]:
    if origin == destination:
        return 0, 0
    segment = load_route_matrix()["route_lookup"][(origin, destination)]
    return int(segment["distance_km"]), int(segment["duration_minutes"])


def _lot(batch, qty: Decimal) -> routing.Lot:
    return routing.Lot(batch.batch_id, kg(qty), current_remaining(batch))


def _batch_candidates(db: Session, now: datetime, ambient: float) -> dict[Key, Candidate]:
    cfg = load_domain_config()
    hub = _location_id(LocationType.HUB)
    found: dict[Key, Candidate] = {}
    for batch in batch_repo.list_all(db, current_location=BatchLocation.HUB):
        if batch.available_kg <= 0 or batch.trip_recommendation_id is not None:
            continue
        key = ("BATCH", batch.batch_id)
        lots = (_lot(batch, batch.available_kg),)
        if (
            batch.status == BatchStatus.MENUNGGU_LOGISTIK
            and batch.storage_route == StorageRoute.COLD_STORAGE
        ):
            due = clock.to_wita(batch.intake_time) + timedelta(
                hours=cfg.shelf_life.max_hours_before_cold_storage
            )
            deadline = pickup_deadline_to_cold_storage(batch.intake_time, now, cfg.shelf_life)
            job = routing.Job(batch.batch_id, routing.TO_COLD_STORAGE, due, lots, ())
            found[key] = Candidate(deadline, job=job)
        elif batch.status == BatchStatus.DIALOKASIKAN_EKSPOR:
            day = batch.export_handover_date or default_export_handover_date(
                batch.intake_time, cfg.planning
            )
            handover = export_handover_datetime(day, cfg.planning)
            minutes = _travel(hub, _location_id(LocationType.ARMADA_EKSPOR))[1]
            deadline = pickup_deadline_to_export(batch.intake_time, day, minutes, cfg.planning)
            remaining = project_remaining(
                current_remaining(batch),
                max(hours_between(now, handover), 0.0),
                ambient,
                cfg.shelf_life,
            )
            blockers = export_blockers(remaining, now, handover, minutes, cfg.shelf_life)
            if blockers:
                reason = " ".join(blockers)
                blocked = routing.Unassigned("BATCH", batch.batch_id, reason)
                found[key] = Candidate(deadline, blocked=blocked)
            else:
                job = routing.Job(batch.batch_id, routing.TO_EXPORT, handover, lots, ())
                found[key] = Candidate(deadline, job=job)
    return found


def _order_candidates(db: Session) -> dict[Key, Candidate]:
    cfg = load_domain_config().orders
    hub = _location_id(LocationType.HUB)
    found: dict[Key, Candidate] = {}
    waiting = (DeliveryStatus.SEDANG_DISIAPKAN, DeliveryStatus.SIAP_DIKIRIM)
    for order in order_repo.list_all(db):
        if (
            order.delivery_status not in waiting
            or order.trip_recommendation_id is not None
            or order.delivery_date is None
        ):
            continue
        minutes = _travel(hub, order.delivery_location_id)[1]
        deadline = pickup_deadline_to_buyer(order.delivery_date, minutes, cfg)
        due = deadline + timedelta(minutes=minutes)
        hub_lots, cold_lots, problem = [], [], None
        for item in order_repo.items_of(db, order.order_id):
            if shortage(db, order, item) > 0:
                problem = "Stok belum teralokasi penuh."
            for row in order_repo.allocations_of_item(db, item.id):
                if row.qty_kg <= 0:
                    continue
                batch = batch_repo.get(db, row.batch_id)
                if batch.current_location == BatchLocation.HUB:
                    hub_lots.append(_lot(batch, row.qty_kg))
                elif batch.current_location == BatchLocation.COLD_STORAGE:
                    cold_lots.append(_lot(batch, row.qty_kg))  # BR-13: sudah ada di sana
                else:
                    problem = f"{batch.batch_id} tidak ada di hub atau cold storage."
        if not (problem or hub_lots or cold_lots):
            problem = "Seluruh isi pesanan sudah susut; tidak ada yang bisa diangkut."
        if problem and order.delivery_date < clock.now().date():
            # Pre-order belum penuh tidak diisi lagi (backfill); keputusan ada di pengelola.
            problem = f"Tanggal kirim sudah lewat; hubungi pembeli. {problem}"
        key = ("ORDER", order.order_id)
        if problem:
            blocked = routing.Unassigned("ORDER", order.order_id, problem)
            found[key] = Candidate(deadline, blocked=blocked)
        else:
            job = routing.Job(
                order.order_id,
                routing.ORDER,
                due,
                tuple(hub_lots),
                tuple(cold_lots),
                order.delivery_location_id,
            )
            found[key] = Candidate(deadline, job=job)
    return found


def _stored_cargo(db: Session, rec: TripRecommendation) -> dict[Key, Lots]:
    """Isi rencana tersimpan per muatan, dari baris ``LOAD`` (berat aktual bila sudah ada)."""
    found: dict[Key, list[tuple[str, Decimal]]] = {}
    for stop in trip_repo.stops_of(db, rec.recommendation_id):
        for cargo in trip_repo.cargos_of(db, stop.id):
            if cargo.action != CargoAction.LOAD:
                continue
            key = ("ORDER", cargo.order_id) if cargo.order_id else ("BATCH", cargo.batch_id)
            qty = cargo.actual_qty_kg if cargo.actual_qty_kg is not None else cargo.qty_kg
            found.setdefault(key, []).append((cargo.batch_id, kg(qty)))
    return {key: tuple(sorted(lots)) for key, lots in found.items()}


def _plan_cargo(plan: routing.Plan) -> dict[Key, Lots]:
    found: dict[Key, list[tuple[str, Decimal]]] = {}
    for stop in plan.stops:
        for cargo in stop.cargos:
            if cargo.action != CargoAction.LOAD:
                continue
            key = ("ORDER", cargo.order_id) if cargo.order_id else ("BATCH", cargo.batch_id)
            found.setdefault(key, []).append((cargo.batch_id, kg(cargo.qty_kg)))
    return {key: tuple(sorted(lots)) for key, lots in found.items()}


def _first_departure(now: datetime) -> datetime:
    """Waktu berangkat paling cepat: ``sekarang + persiapan``, tidak sebelum jam paling awal."""
    cfg = load_domain_config().planning
    ready = clock.to_wita(now) + timedelta(minutes=cfg.dispatch_preparation_minutes)
    if ready.time() < cfg.earliest_departure_time:
        return datetime.combine(ready.date(), cfg.earliest_departure_time, tzinfo=clock.WITA_TZ)
    return ready


def _trip_day(deadline: datetime, first: datetime) -> date:
    """Tanggal perjalanan untuk satu tenggat (BR-25).

    Tenggat sebelum jam berangkat paling awal diangkut pada hari sebelumnya.
    """
    local = clock.to_wita(deadline)
    day = local.date()
    if local.time() < load_domain_config().planning.earliest_departure_time:
        day -= timedelta(days=1)
    return max(first.date(), day)


def _context(db: Session, day: date, now: datetime, ambient: float, cs: ColdStorage):
    cfg = load_domain_config()
    matrix = load_route_matrix()
    earliest = earliest_departure(day, now)
    return routing.Context(
        now=now,
        earliest_departure=earliest,
        day_start=cfg.planning.earliest_departure_time,
        hub=_location_id(LocationType.HUB),
        cold_storage=cs.location_id,
        export=_location_id(LocationType.ARMADA_EKSPOR),
        location_types={
            x["location_id"]: LocationType(x["location_type"]) for x in matrix["locations"]
        },
        travel=_travel,
        dwell_minutes=int(matrix["metadata"]["default_stop_dwell_minutes"]),
        max_stops=int(load_domain_params()["routing"]["max_intermediate_stops"]["value"]),
        ambient_rate=decay_rate(ambient, cfg.shelf_life),
        cold_rate=decay_rate(cs.current_temp_c, cfg.shelf_life),
        min_arrival_hours=cfg.shelf_life.min_remaining_on_arrival_hours,
    )


def _vehicles(db: Session, day: date) -> list[routing.VehicleSpec]:
    """Armada tersedia yang belum dipakai rencana disetujui pada tanggal itu."""
    busy = {
        rec.vehicle_id for rec in trip_repo.list_all(db, trip_date=day) if rec.status in _COMMITTED
    }
    return [
        routing.VehicleSpec(
            v.vehicle_id, kg(v.capacity_kg), v.base_fee, v.per_km_fee, v.has_thermal_box
        )
        for v in master_repo.vehicles(db)
        if v.is_available and v.vehicle_id not in busy
    ]


def _fit_cold_storage(
    members: list[Candidate], capacity: _Capacity
) -> tuple[list[routing.Job], list[routing.Unassigned]]:
    """Menyaring batch ke cold storage yang tidak muat (tenggat terdekat didahulukan)."""
    jobs, rejected = [], [c.blocked for c in members if c.blocked]
    free = capacity.free
    for job in sorted((c.job for c in members if c.job), key=lambda j: (j.due, j.job_id)):
        if job.kind == routing.TO_COLD_STORAGE:
            if job.qty_kg > free:
                reason = (
                    f"Cold storage penuh: sisa {float(free):g} kg, batch {float(job.qty_kg):g} kg."
                )
                rejected.append(routing.Unassigned("BATCH", job.job_id, reason))
                continue
            free -= job.qty_kg
        jobs.append(job)
    return jobs, rejected


def _cold_kg(cargo: dict[Key, Lots], cold_keys: set[Key]) -> Decimal:
    return sum((q for k in cold_keys & set(cargo) for _, q in cargo[k]), Decimal("0"))


def _build(
    db: Session,
    day: date,
    members: dict[Key, Candidate],
    now: datetime,
    ambient: float,
    capacity: _Capacity,
    vehicles: list[routing.VehicleSpec] | None = None,
    **options: object,
) -> tuple[routing.Plan, list[tuple[str, str, int]]]:
    """Menyusun rencana dan jejak *tool* (nama, ringkasan, durasi ms) untuk BR-08."""
    logs = []
    started = time.perf_counter()

    def log(name: str, summary: str) -> None:
        nonlocal started
        now_s = time.perf_counter()
        logs.append((name, summary, round((now_s - started) * 1000)))
        started = now_s

    values = list(members.values())
    jobs, rejected = _fit_cold_storage(values, capacity)
    log("get_pending_cargo", f"{len(values)} muatan menunggu untuk {day.isoformat()}.")
    vehicles = _vehicles(db, day) if vehicles is None else vehicles
    log("list_vehicles", f"{len(vehicles)} armada tersedia.")
    plan = routing.plan_trip(
        jobs, vehicles, _context(db, day, now, ambient, capacity.storage), rejected, **options
    )
    log("plan_route", f"Urutan terbaik dipilih, jarak {plan.total_distance_km} km.")
    log(
        "check_constraints",
        f"{len(plan.unassigned)} muatan tidak terangkut, {len(plan.warnings)} peringatan.",
    )
    log(
        "compute_cost",
        f"Total {format_rupiah(plan.total_cost)}, {format_rupiah(plan.cost_per_kg)}/kg.",
    )
    return plan, logs


def _warnings(db: Session, plan: routing.Plan, cs: ColdStorage, cold_in_plan: bool) -> list[str]:
    warnings = list(plan.warnings)
    full = any(u.reason.startswith("Cold storage penuh") for u in plan.unassigned)
    message = capacity_warning(db, cs) if cold_in_plan or full else None
    if message:
        warnings.append(message)
    return warnings


def _write(
    db: Session,
    rec: TripRecommendation,
    plan: routing.Plan,
    logs: list[tuple[str, str, int]],
    warnings: list[str],
    now: datetime,
    status: ToolCallStatus = ToolCallStatus.OK,
) -> None:
    rec.vehicle_id = plan.vehicle_id
    rec.departure_time = plan.departure_time
    rec.estimated_return_time = plan.return_time
    rec.total_distance_km = plan.total_distance_km
    rec.total_cost = plan.total_cost
    rec.cost_per_kg = plan.cost_per_kg
    rec.outbound_load_utilization_percent = plan.outbound_percent
    rec.return_load_utilization_percent = plan.return_percent
    rec.peak_load_kg = plan.peak_load_kg
    rec.savings_vs_separate_trips_percent = plan.savings_percent
    rec.ai_explanation = (
        f"Rute dihitung otomatis: {len(plan.stops) - 2} titik, {plan.total_distance_km} km, "
        f"biaya {format_rupiah(plan.total_cost)} ({format_rupiah(plan.cost_per_kg)}/kg). "
        "Urutan dipilih agar tenggat antar terpenuhi dengan jarak terpendek."
    )
    rec.warnings = warnings
    rec.unassigned_items = [
        {"type": u.item_type, "id": u.item_id, "reason": u.reason} for u in plan.unassigned
    ]
    rec.is_fallback_mode = True
    rec.updated_at = now
    db.flush()
    for number, stop in enumerate(plan.stops, start=1):
        row = TripStop(
            trip_recommendation_id=rec.recommendation_id,
            stop_no=number,
            leg=stop.leg,
            stop_type=stop.stop_type,
            location_id=stop.location_id,
            eta=stop.eta,
        )
        db.add(row)
        db.flush()
        for cargo in stop.cargos:
            db.add(
                TripStopCargo(
                    trip_stop_id=row.id,
                    action=cargo.action,
                    cargo_type=CargoType(cargo.cargo_type),
                    batch_id=cargo.batch_id,
                    order_id=cargo.order_id,
                    qty_kg=cargo.qty_kg,
                )
            )
    for step, (name, summary, duration) in enumerate(logs, start=1):
        db.add(
            AiToolLog(
                trip_recommendation_id=rec.recommendation_id,
                step=step,
                tool_name=name,
                summary=summary,
                status=status,
                duration_ms=duration,
                created_at=now,
            )
        )
    db.flush()


def candidates_now(db: Session, now: datetime) -> dict[Key, Candidate]:
    """Semua muatan yang belum masuk rencana disetujui."""
    ambient = get_weather(now).temperature_c
    return _batch_candidates(db, now, ambient) | _order_candidates(db)


def stored_cargo(db: Session, rec: TripRecommendation) -> dict[Key, Lots]:
    return _stored_cargo(db, rec)


def job_lots(job: routing.Job) -> Lots:
    """Isi satu muatan dalam bentuk yang sama dengan :func:`stored_cargo`."""
    return tuple(sorted((x.batch_id, kg(x.qty_kg)) for x in job.hub_lots + job.cold_lots))


def is_frozen(rec: TripRecommendation) -> bool:
    """Draf pilihan manusia: tidak diisi atau disusun ulang selama masih berlaku."""
    return rec.status == RecommendationStatus.DIREVISI_AI or (
        rec.status == RecommendationStatus.MENUNGGU_PERSETUJUAN
        and rec.created_by == RecommendationCreatedBy.PENGELOLA
    )


def booked_cold_kg(db: Session, plans: list[TripRecommendation]) -> Decimal:
    """Kg yang akan dibongkar di cold storage oleh rencana disetujui atau berjalan."""
    booked = Decimal("0")
    for rec in plans:
        if rec.status not in _COMMITTED:
            continue
        for stop in trip_repo.stops_of(db, rec.recommendation_id):
            for row in trip_repo.cargos_of(db, stop.id):
                if (
                    row.action == CargoAction.LOAD
                    and row.cargo_type == CargoType.KE_COLD_STORAGE
                    and row.batch.current_location != BatchLocation.COLD_STORAGE
                ):
                    booked += kg(row.qty_kg)
    return booked


def available_vehicles(db: Session, day: date) -> list[routing.VehicleSpec]:
    return _vehicles(db, day)


def build_plan(
    db: Session,
    day: date,
    members: dict[Key, Candidate],
    now: datetime,
    booked: Decimal,
    **options: object,
) -> tuple[routing.Plan, list[tuple[str, str, int]]]:
    """(rencana, jejak tool) untuk tolak dan ``generate``; ``options`` diteruskan ke perencana."""
    capacity = _Capacity(master_repo.cold_storage(db), booked)
    ambient = get_weather(now).temperature_c
    return _build(db, day, members, now, ambient, capacity, **options)


def earliest_departure(day: date, now: datetime) -> datetime:
    """Jam berangkat paling awal pada ``day``."""
    start = load_domain_config().planning.earliest_departure_time
    return max(_first_departure(now), datetime.combine(day, start, tzinfo=clock.WITA_TZ))


def write_plan(
    db: Session,
    rec: TripRecommendation,
    plan: routing.Plan,
    logs: list[tuple[str, str, int]],
    cold_in_plan: bool,
    now: datetime,
) -> None:
    """Mengganti rute ``rec`` dengan hasil perencana jalur cadangan (tanpa LLM)."""
    trip_repo.clear_route(db, rec.recommendation_id)
    cs = master_repo.cold_storage(db)
    warnings = _warnings(db, plan, cs, cold_in_plan)
    _write(db, rec, plan, logs, warnings, now, ToolCallStatus.FALLBACK)


def new_record(db: Session, created_by: RecommendationCreatedBy, now: datetime):
    return TripRecommendation(
        recommendation_id=trip_repo.next_id(db),
        created_by=created_by,
        status=RecommendationStatus.MENUNGGU_PERSETUJUAN,
        holds_cargo=False,
        quick_reject_reasons=list(QUICK_REJECT),
        discussion_history=[],
        created_at=now,
    )


def add_note(rec: TripRecommendation, role: str, message: str, now: datetime) -> None:
    entry = {"role": role, "message": message, "timestamp": clock.to_iso(now)}
    rec.discussion_history = [*(rec.discussion_history or []), entry]


def _discard(rec: TripRecommendation, message: str, now: datetime) -> None:
    rec.status = RecommendationStatus.DITOLAK
    rec.updated_at = now
    add_note(rec, "AI", message, now)


def _still_valid(
    db: Session,
    rec: TripRecommendation,
    stored: dict[Key, Lots],
    candidates: dict[Key, Candidate],
    now: datetime,
    capacity: _Capacity,
    cold_keys: set[Key],
) -> bool:
    jobs = {k: c.job for k, c in candidates.items() if c.job}
    return (
        all(k in jobs and job_lots(jobs[k]) == lots for k, lots in stored.items())
        and clock.to_wita(rec.departure_time) >= now
        and any(v.vehicle_id == rec.vehicle_id for v in _vehicles(db, rec.trip_date))
        and _cold_kg(stored, cold_keys) <= capacity.free
    )


def request_auto_plan(db: Session, trigger: str) -> None:
    """Membuat atau memperbarui draf rencana. Pemanggil yang ``commit``."""
    cs = master_repo.cold_storage(db)
    if cs is None:
        return
    db.flush()
    now = clock.now()
    first = _first_departure(now)
    cfg = load_domain_config()
    ambient = get_weather(now).temperature_c
    horizon = now + timedelta(hours=cfg.planning.planning_horizon_hours)
    candidates = _batch_candidates(db, now, ambient) | _order_candidates(db)
    cold_keys = {
        k for k, c in candidates.items() if c.job and c.job.kind == routing.TO_COLD_STORAGE
    }

    plans = trip_repo.list_all(db)
    capacity = _Capacity(cs, booked_cold_kg(db, plans))
    planned: set[Key] = set()
    held: set[Key] = set()
    for rec in plans:
        if rec.status in _COMMITTED:
            planned |= set(_stored_cargo(db, rec))
        elif rec.holds_cargo:
            held |= set(_stored_cargo(db, rec))

    drafts: dict[date, list[tuple[TripRecommendation, dict[Key, Lots]]]] = {}
    stale: list[tuple[TripRecommendation, dict[Key, Lots]]] = []
    for rec in plans:
        if rec.status not in _EDITABLE:
            continue
        cargo = _stored_cargo(db, rec)
        if not is_frozen(rec):
            drafts.setdefault(max(rec.trip_date, first.date()), []).append((rec, cargo))
        elif _still_valid(db, rec, cargo, candidates, now, capacity, cold_keys):
            planned |= set(cargo)
            capacity.booked += _cold_kg(cargo, cold_keys)
        else:
            stale.append((rec, cargo))

    for rec, cargo in stale:
        members = {k: candidates[k] for k in cargo if k in candidates and k not in planned}
        day = max(rec.trip_date, first.date())
        plan, logs = _build(db, day, members, now, ambient, capacity) if members else (None, [])
        content = _plan_cargo(plan) if plan else {}
        if not content:
            _discard(rec, "Revisi sebelumnya tidak berlaku lagi: tidak ada muatan.", now)
            continue
        cold_kg = _cold_kg(content, cold_keys)
        capacity.booked += cold_kg
        planned |= set(content)
        trip_repo.clear_route(db, rec.recommendation_id)
        add_note(rec, "AI", "Revisi sebelumnya tidak berlaku lagi; rencana disusun ulang.", now)
        rec.trigger = RecommendationTrigger(trigger)
        rec.trip_date = day
        _write(db, rec, plan, logs, _warnings(db, plan, cs, cold_kg > 0), now)

    in_drafts = {k for group in drafts.values() for _, cargo in group for k in cargo}

    fresh: dict[date, dict[Key, Candidate]] = {}
    for key, candidate in candidates.items():
        if key not in planned | held | in_drafts and candidate.deadline <= horizon:
            day = _trip_day(candidate.deadline, first)
            fresh.setdefault(day, {})[key] = candidate

    for day in sorted(set(drafts) | set(fresh)):
        members = dict(fresh.get(day, {}))
        existing = drafts.get(day, [])
        for _, cargo in existing:
            members |= {
                k: candidates[k] for k in cargo if k in candidates and k not in planned | held
            }
        rec, stored = existing[0] if existing else (None, {})
        for extra, _ in existing[1:]:
            _discard(extra, f"Digabung ke {rec.recommendation_id} karena tanggalnya sama.", now)

        plan, logs = _build(db, day, members, now, ambient, capacity) if members else (None, [])
        content = _plan_cargo(plan) if plan else {}
        cold_kg = _cold_kg(content, cold_keys)
        if rec is not None:
            unchanged = (
                len(existing) == 1
                and content == stored
                and {(u["type"], u["id"], u["reason"]) for u in rec.unassigned_items}
                == {(u.item_type, u.item_id, u.reason) for u in (plan.unassigned if plan else ())}
                and clock.to_wita(rec.departure_time) >= now
                and any(v.vehicle_id == rec.vehicle_id for v in _vehicles(db, day))
            )
            if unchanged:
                capacity.booked += cold_kg
                planned |= set(content)
                continue
        if not content:
            if rec is not None:
                _discard(rec, "Tidak ada lagi muatan yang bisa diangkut pada draf ini.", now)
            continue
        capacity.booked += cold_kg
        planned |= set(content)
        warnings = _warnings(db, plan, cs, cold_kg > 0)
        if rec is None:
            rec = new_record(db, RecommendationCreatedBy.SISTEM, now)
        else:
            trip_repo.clear_route(db, rec.recommendation_id)
            add_note(rec, "AI", "Draf disusun ulang karena muatan atau jadwal berubah.", now)
        rec.trigger = RecommendationTrigger(trigger)
        rec.trip_date = day
        db.add(rec)
        _write(db, rec, plan, logs, warnings, now)
