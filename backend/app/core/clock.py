from datetime import datetime
from zoneinfo import ZoneInfo

WITA_TZ = ZoneInfo("Asia/Makassar")

_simulated_now: datetime | None = None


def _ensure_wita(dt: datetime) -> datetime:
    """Memastikan objek datetime selalu memiliki zona waktu Asia/Makassar (+08:00)."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=WITA_TZ)
    return dt.astimezone(WITA_TZ)


def to_wita(dt: datetime) -> datetime:
    """Mengembalikan objek datetime dalam zona waktu Asia/Makassar (+08:00).

    Berguna saat membaca DateTime dari SQLite yang mengembalikan datetime naive.
    """
    return _ensure_wita(dt)


def is_simulated() -> bool:
    """True bila jam simulasi sudah disetel (dipakai pemulihan jam setelah restart, S5)."""
    return _simulated_now is not None


def now() -> datetime:
    """Mengembalikan waktu saat ini dalam zona WITA (atau jam simulasi jika disetel)."""
    if _simulated_now is not None:
        return _simulated_now
    return datetime.now(WITA_TZ)


def to_iso(dt: datetime | None = None) -> str:
    """Memformat datetime ke string ISO 8601 zona Asia/Makassar (+08:00)."""
    target = _ensure_wita(dt) if dt is not None else now()
    return target.isoformat(timespec="seconds")


def set_simulated_now(dt: datetime) -> datetime:
    """Menyetel jam simulasi agar pengujian dan demo tidak bergantung pada jam sistem."""
    global _simulated_now
    _simulated_now = _ensure_wita(dt)
    return _simulated_now


def reset() -> None:
    """Mengembalikan jam aplikasi ke waktu nyata."""
    global _simulated_now
    _simulated_now = None
