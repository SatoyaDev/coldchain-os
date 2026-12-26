"""Perencana rute deterministik satu truk dua arah (BR-11..BR-14, BR-20, BR-25).

Fungsi murni: tanpa database, jam, atau jaringan. LLM tidak boleh mengubah angkanya.

**Bentuk perjalanan**::

    HUB (muat) -> [titik berangkat] -> [muat di cold storage -> pembeli] -> HUB

* Titik berangkat: bongkar cold storage, serah ekspor, pembeli dengan stok hub saja.
* Leg pulang: pesanan yang punya stok dari cold storage. Pesanan campuran membawa stok hubnya
  sepanjang jalan dan turun di **satu stop** (BR-11).
* Bila titik berangkat terakhir adalah cold storage dan langsung memuat di sana, keduanya
  digabung menjadi satu stop.

**Memilih urutan**: semua urutan dicoba (paling banyak ``max_stops`` = 6, jadi <= 720), muatan
puncak harus <= kapasitas (BR-12), lalu diambil yang keterlambatan totalnya terkecil, kemudian
jaraknya terpendek.

**Waktu**: ``eta = berangkat stop sebelumnya + durasi``; berangkat = ``eta + dwell``. Jam
berangkat dari hub dibuat **selambat mungkin** agar semua tenggat terpenuhi, tetapi tidak
lebih awal dari ``earliest_departure``. Bila jam ideal itu jatuh dini hari (sebelum
``day_start``), truk berangkat secepatnya, jadi malam sebelumnya.
Tenggat ke cold storage adalah tenggat *keluar hub*
(``intake + max_hours_before_cold_storage``); tenggat pembeli dan ekspor adalah tenggat *tiba*.

**Pilihan armada**: yang ber-box termal didahulukan, lalu yang termurah. Armada tanpa box termal
tetap boleh dipakai dan diberi peringatan.
**Revisi (tolak rencana)**: ``departure_at`` mengunci jam berangkat; ``after_sequence`` meminta
urutan peringkat berikutnya (terlambat, lalu jarak) setelah urutan yang diberikan.

**Biaya** (BR-14): ``base_fee + per_km_fee x km``; ``cost_per_kg`` dibulatkan ``ROUND_HALF_UP``.
**Penghematan** = ``(jumlah biaya bila tiap muatan jalan sendiri - biaya gabungan) / jumlah``;
``None`` bila hanya satu muatan atau hasilnya negatif.

**Tidak muat**: muatan dimasukkan satu per satu dari tenggat paling mendesak; yang membuat
rencana tidak layak (kapasitas atau jumlah titik) dicatat di ``unassigned``.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from decimal import Decimal
from itertools import permutations

from app.domain.pricing import round_half_up
from app.models.enums import CargoAction, CargoType, LocationType, TripLeg

TO_COLD_STORAGE = "TO_COLD_STORAGE"
TO_EXPORT = "TO_EXPORT"
ORDER = "ORDER"


@dataclass(frozen=True)
class Lot:
    """Sejumlah kg dari satu batch beserta sisa umur simpannya sekarang (jam)."""

    batch_id: str
    qty_kg: Decimal
    remaining_hours: float


@dataclass(frozen=True)
class Job:
    """Satu muatan yang harus diangkut: batch ke cold storage/ekspor, atau satu pesanan.

    Untuk batch, ``hub_lots`` berisi satu lot dan ``job_id`` = batch_id.
    """

    job_id: str
    kind: str
    due: datetime
    hub_lots: tuple[Lot, ...]
    cold_lots: tuple[Lot, ...]
    location_id: str | None = None  # lokasi pembeli (hanya pesanan)

    @property
    def item_type(self) -> str:
        return "ORDER" if self.kind == ORDER else "BATCH"

    @property
    def qty_kg(self) -> Decimal:
        return sum((x.qty_kg for x in self.hub_lots + self.cold_lots), Decimal("0"))


@dataclass(frozen=True)
class VehicleSpec:
    vehicle_id: str
    capacity_kg: Decimal
    base_fee: int
    per_km_fee: int
    has_thermal_box: bool = False


@dataclass(frozen=True)
class Context:
    now: datetime
    earliest_departure: datetime
    hub: str
    cold_storage: str
    export: str
    location_types: Mapping[str, LocationType]
    travel: Callable[[str, str], tuple[int, int]]  # (km, menit)
    dwell_minutes: int
    max_stops: int
    ambient_rate: float  # jam umur simpan terkuras per jam, di hub dan di jalan
    cold_rate: float
    min_arrival_hours: float
    day_start: time  # jam paling awal truk boleh berangkat (WITA)


@dataclass(frozen=True)
class Cargo:
    action: CargoAction
    cargo_type: CargoType
    batch_id: str
    order_id: str | None
    qty_kg: Decimal


@dataclass(frozen=True)
class Stop:
    location_id: str
    stop_type: LocationType
    leg: TripLeg
    eta: datetime
    cargos: tuple[Cargo, ...]


@dataclass(frozen=True)
class Unassigned:
    item_type: str
    item_id: str
    reason: str


@dataclass(frozen=True)
class Plan:
    """``stops`` kosong berarti tidak ada muatan yang bisa diangkut (lihat ``unassigned``)."""

    vehicle_id: str | None
    departure_time: datetime | None
    return_time: datetime | None
    stops: tuple[Stop, ...]
    total_distance_km: int
    total_cost: int
    cost_per_kg: int
    peak_load_kg: Decimal
    outbound_percent: int
    return_percent: int
    savings_percent: int | None
    warnings: tuple[str, ...]
    unassigned: tuple[Unassigned, ...]


@dataclass
class _Node:
    """Stop yang belum berurutan dan belum berjam."""

    location_id: str
    leg: TripLeg
    cargos: list[Cargo]
    jobs: list[Job]  # muatan yang selesai (dibongkar) di sini


def _cargo(action: CargoAction, job: Job, lot: Lot, *, from_cold: bool) -> Cargo:
    if job.kind == TO_COLD_STORAGE:
        cargo_type = CargoType.KE_COLD_STORAGE
    elif job.kind == TO_EXPORT:
        cargo_type = CargoType.KE_ARMADA_EKSPOR
    elif from_cold:
        cargo_type = CargoType.DARI_COLD_STORAGE_KE_PEMBELI
    else:
        cargo_type = CargoType.KE_PEMBELI
    order_id = job.job_id if job.kind == ORDER else None
    return Cargo(action, cargo_type, lot.batch_id, order_id, lot.qty_kg)


def _nodes(jobs: Sequence[Job], ctx: Context) -> tuple[list[Cargo], list[_Node], list[_Node], list]:
    """(muatan hub, titik berangkat, titik pembeli leg pulang, muatan dari cold storage)."""
    hub_loads: list[Cargo] = []
    cold_loads: list[Cargo] = []
    out: dict[str, _Node] = {}
    back: dict[str, _Node] = {}
    for job in jobs:
        if job.kind == ORDER:
            target = back if job.cold_lots else out
            location = job.location_id
        else:
            target = out
            location = ctx.cold_storage if job.kind == TO_COLD_STORAGE else ctx.export
        leg = TripLeg.RETURN if target is back else TripLeg.OUTBOUND
        node = target.setdefault(location, _Node(location, leg, [], []))
        node.jobs.append(job)
        for lot in job.hub_lots:
            hub_loads.append(_cargo(CargoAction.LOAD, job, lot, from_cold=False))
            node.cargos.append(_cargo(CargoAction.UNLOAD, job, lot, from_cold=False))
        for lot in job.cold_lots:
            cold_loads.append(_cargo(CargoAction.LOAD, job, lot, from_cold=True))
            node.cargos.append(_cargo(CargoAction.UNLOAD, job, lot, from_cold=True))
    return hub_loads, list(out.values()), list(back.values()), cold_loads


def _sequence(
    out: Sequence[_Node], back: Sequence[_Node], cold_loads: list[Cargo], ctx: Context
) -> list[_Node]:
    seq = list(out)
    if not cold_loads:
        return seq
    if seq and seq[-1].location_id == ctx.cold_storage:
        last = seq[-1]
        seq[-1] = _Node(
            last.location_id, TripLeg.RETURN, [*last.cargos, *cold_loads], list(last.jobs)
        )
    else:
        seq.append(_Node(ctx.cold_storage, TripLeg.RETURN, list(cold_loads), []))
    return seq + list(back)


def _peak(hub_loads: Sequence[Cargo], seq: Sequence[_Node]) -> tuple[Decimal, Decimal]:
    """Muatan puncak leg berangkat dan leg pulang (BR-12)."""
    load = sum((c.qty_kg for c in hub_loads), Decimal("0"))
    peaks = {TripLeg.OUTBOUND: load, TripLeg.RETURN: Decimal("0")}
    for node in seq:
        for cargo in node.cargos:
            load += cargo.qty_kg if cargo.action == CargoAction.LOAD else -cargo.qty_kg
        peaks[node.leg] = max(peaks[node.leg], load)
    return peaks[TripLeg.OUTBOUND], peaks[TripLeg.RETURN]


def _offsets(seq: Sequence[_Node], ctx: Context) -> tuple[list[int], int, int]:
    """(menit tiba tiap stop sejak berangkat, menit kembali ke hub, total km)."""
    here, clock, km, arrivals = ctx.hub, 0, 0, []
    for index, node in enumerate(seq):
        distance, minutes = ctx.travel(here, node.location_id)
        km += distance
        clock += minutes + (ctx.dwell_minutes if index else 0)
        arrivals.append(clock)
        here = node.location_id
    distance, minutes = ctx.travel(here, ctx.hub)
    return arrivals, clock + ctx.dwell_minutes + minutes, km + distance


def _deadlines(seq: Sequence[_Node], arrivals: Sequence[int]) -> list[tuple[Job, datetime, int]]:
    """(muatan, tenggat, menit sejak berangkat yang diukur terhadap tenggat itu)."""
    found = []
    for node, offset in zip(seq, arrivals, strict=True):
        for job in node.jobs:
            found.append((job, job.due, 0 if job.kind == TO_COLD_STORAGE else offset))
    return found


def _departure(deadlines: Sequence[tuple[Job, datetime, int]], ctx: Context) -> datetime:
    latest = min(due - timedelta(minutes=offset) for _, due, offset in deadlines)
    # Jam ideal yang jatuh sebelum jam kerja (dini hari) tidak dipakai: berangkat secepatnya,
    # yaitu malam sebelumnya, agar tenggat tetap terpenuhi.
    if latest.astimezone(ctx.earliest_departure.tzinfo).time() < ctx.day_start:
        return ctx.earliest_departure
    return max(latest, ctx.earliest_departure)


def _lateness(deadlines: Sequence[tuple[Job, datetime, int]], departure: datetime) -> float:
    return sum(
        max((departure + timedelta(minutes=offset) - due).total_seconds(), 0.0)
        for _, due, offset in deadlines
    )


@dataclass
class _Route:
    seq: list[_Node]
    departure: datetime
    arrivals: list[int]
    back_minutes: int
    km: int
    hub_loads: list[Cargo]


def _best_route(
    jobs: Sequence[Job],
    capacity: Decimal,
    ctx: Context,
    departure_at: datetime | None = None,
    after_sequence: Sequence[str] | None = None,
) -> _Route | None:
    hub_loads, out, back, cold_loads = _nodes(jobs, ctx)
    if len(_sequence(out, back, cold_loads, ctx)) > ctx.max_stops:
        # Urutan lain mungkin masih bisa menggabungkan titik cold storage.
        merge = cold_loads and any(n.location_id == ctx.cold_storage for n in out)
        if not merge or len(out) + len(back) > ctx.max_stops:
            return None
    ranked: list[tuple[tuple[float, int], _Route]] = []
    for out_order in permutations(sorted(out, key=lambda n: n.location_id)):
        for back_order in permutations(sorted(back, key=lambda n: n.location_id)):
            seq = _sequence(out_order, back_order, cold_loads, ctx)
            if len(seq) > ctx.max_stops or max(_peak(hub_loads, seq)) > capacity:
                continue
            arrivals, back_minutes, km = _offsets(seq, ctx)
            deadlines = _deadlines(seq, arrivals)
            departure = departure_at or _departure(deadlines, ctx)
            key = (_lateness(deadlines, departure), km)
            route = _Route(seq, departure, arrivals, back_minutes, km, hub_loads)
            ranked.append((key, route))
    ranked.sort(key=lambda item: item[0])  # stabil: seri memakai urutan permutasi
    routes = [route for _, route in ranked]
    if after_sequence is None:
        return routes[0] if routes else None
    orders = [[node.location_id for node in route.seq] for route in routes]
    current = list(after_sequence)
    if current not in orders:
        return routes[0] if routes else None
    position = orders.index(current) + 1
    return routes[position] if position < len(routes) else None


def _cost(vehicle: VehicleSpec, km: int) -> int:
    return vehicle.base_fee + vehicle.per_km_fee * km


def _cheapest(
    jobs: Sequence[Job],
    vehicles: Sequence[VehicleSpec],
    ctx: Context,
    departure_at: datetime | None = None,
    after_sequence: Sequence[str] | None = None,
) -> tuple[int, VehicleSpec, _Route] | None:
    """Armada bertermal dulu, lalu biaya terendah, lalu ``vehicle_id``."""
    options = []
    for vehicle in sorted(vehicles, key=lambda v: v.vehicle_id):
        route = _best_route(jobs, vehicle.capacity_kg, ctx, departure_at, after_sequence)
        if route is not None:
            options.append((_cost(vehicle, route.km), vehicle, route))
    return min(
        options,
        key=lambda o: (not o[1].has_thermal_box, o[0], o[1].vehicle_id),
        default=None,
    )


def _savings(
    jobs: Sequence[Job], total: int, vehicles: Sequence[VehicleSpec], ctx: Context
) -> int | None:
    if len(jobs) < 2:
        return None
    separate = 0
    for job in jobs:
        alone = _cheapest([job], vehicles, ctx)
        if alone is None:
            return None
        separate += alone[0]
    if separate <= 0 or total > separate:
        return None
    return round_half_up(Decimal(separate - total) * 100 / Decimal(separate))


def _remaining_at_arrival(
    lot: Lot, from_cold: bool, ctx: Context, loaded: datetime, arrival: datetime
) -> float:
    """Sisa umur saat tiba: di tempat simpan sampai dimuat, lalu di jalan pada suhu ruang."""
    stored_rate = ctx.cold_rate if from_cold else ctx.ambient_rate
    stored = (loaded - ctx.now).total_seconds() / 3600
    travelled = (arrival - loaded).total_seconds() / 3600
    return lot.remaining_hours - stored * stored_rate - travelled * ctx.ambient_rate


def _warnings(route: _Route, ctx: Context) -> list[str]:
    messages = []
    arrivals = [route.departure + timedelta(minutes=m) for m in route.arrivals]
    cold_loaded = next(
        (
            eta
            for node, eta in zip(route.seq, arrivals, strict=True)
            if any(
                c.cargo_type == CargoType.DARI_COLD_STORAGE_KE_PEMBELI
                and c.action == CargoAction.LOAD
                for c in node.cargos
            )
        ),
        route.departure,
    )
    for node, eta in zip(route.seq, arrivals, strict=True):
        for job in node.jobs:
            if job.kind == TO_COLD_STORAGE:
                if route.departure > job.due:
                    messages.append(
                        f"{job.job_id} sudah melewati batas simpan di hub sebelum ke cold storage."
                    )
                continue
            if eta > job.due:
                messages.append(f"{job.job_id} diperkirakan terlambat: tiba {eta:%d/%m %H.%M}.")
            lots = [(x, False) for x in job.hub_lots] + [(x, True) for x in job.cold_lots]
            lowest = min(
                _remaining_at_arrival(lot, cold, ctx, cold_loaded if cold else route.departure, eta)
                for lot, cold in lots
            )
            if lowest < ctx.min_arrival_hours:
                messages.append(
                    f"{job.job_id}: sisa umur saat tiba di bawah {ctx.min_arrival_hours:g} jam."
                )
            if job.hub_lots and job.cold_lots:
                messages.append(
                    f"Pesanan campuran {job.job_id} turun di leg pulang; "
                    "stok hub ikut sepanjang perjalanan."
                )
    return messages


def _vehicle_warnings(vehicle: VehicleSpec) -> list[str]:
    if vehicle.has_thermal_box:
        return []
    return [f"Armada {vehicle.vehicle_id} tanpa box termal; stroberi terpapar suhu luar."]


def plan_trip(
    jobs: Sequence[Job],
    vehicles: Sequence[VehicleSpec],
    ctx: Context,
    unassigned: Sequence[Unassigned] = (),
    *,
    departure_at: datetime | None = None,
    after_sequence: Sequence[str] | None = None,
) -> Plan:
    """Menyusun satu rencana dari ``jobs``; ``unassigned`` awal ikut dibawa ke hasil."""
    accepted: list[Job] = []
    rejected = list(unassigned)
    biggest = max((v.capacity_kg for v in vehicles), default=Decimal("0"))
    for job in sorted(jobs, key=lambda j: (j.due, j.job_id)):
        if vehicles and _best_route([*accepted, job], biggest, ctx) is not None:
            accepted.append(job)
            continue
        reason = (
            "Tidak ada armada tersedia."
            if not vehicles
            else "Tidak muat: melebihi kapasitas armada atau jumlah titik maksimum."
        )
        rejected.append(Unassigned(job.item_type, job.job_id, reason))
    chosen = None
    if accepted:
        chosen = _cheapest(accepted, vehicles, ctx, departure_at, after_sequence)
    if chosen is None:
        return Plan(None, None, None, (), 0, 0, 0, Decimal("0"), 0, 0, None, (), tuple(rejected))

    total, vehicle, route = chosen
    stops = [
        Stop(ctx.hub, LocationType.HUB, TripLeg.OUTBOUND, route.departure, tuple(route.hub_loads))
    ]
    for node, minutes in zip(route.seq, route.arrivals, strict=True):
        stops.append(
            Stop(
                node.location_id,
                ctx.location_types[node.location_id],
                node.leg,
                route.departure + timedelta(minutes=minutes),
                tuple(node.cargos),
            )
        )
    back = route.departure + timedelta(minutes=route.back_minutes)
    stops.append(Stop(ctx.hub, LocationType.HUB, TripLeg.RETURN, back, ()))
    carried = sum((job.qty_kg for job in accepted), Decimal("0"))
    outbound, returning = _peak(route.hub_loads, route.seq)
    percent = Decimal(100) / vehicle.capacity_kg
    return Plan(
        vehicle_id=vehicle.vehicle_id,
        departure_time=route.departure,
        return_time=back,
        stops=tuple(stops),
        total_distance_km=route.km,
        total_cost=total,
        cost_per_kg=round_half_up(Decimal(total) / carried),
        peak_load_kg=max(outbound, returning),
        outbound_percent=round_half_up(outbound * percent),
        return_percent=round_half_up(returning * percent),
        savings_percent=_savings(accepted, total, vehicles, ctx),
        warnings=tuple(_warnings(route, ctx) + _vehicle_warnings(vehicle)),
        unassigned=tuple(rejected),
    )
