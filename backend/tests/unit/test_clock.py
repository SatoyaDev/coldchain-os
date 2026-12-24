from datetime import UTC, datetime, timedelta

from app.core import clock


def test_clock_now_uses_asia_makassar_timezone() -> None:
    """clock.now() harus mengembalikan waktu sadar zona WITA (+08:00)."""
    current = clock.now()

    assert current.tzinfo is not None
    assert current.utcoffset() == timedelta(hours=8)


def test_clock_to_iso_formats_wita_offset() -> None:
    """Format ISO 8601 wajib menyertakan offset +08:00."""
    dt = datetime(2026, 12, 16, 7, 30, 0, tzinfo=clock.WITA_TZ)

    formatted = clock.to_iso(dt)

    assert formatted == "2026-12-16T07:30:00+08:00"


def test_clock_simulated_override_and_reset() -> None:
    """Jam simulasi dapat dioverride untuk pengujian dan dikembalikan ke waktu nyata."""
    target = datetime(2026, 12, 16, 10, 15, 0, tzinfo=UTC)
    try:
        clock.set_simulated_now(target)
        simulated = clock.now()
        assert simulated == datetime(2026, 12, 16, 18, 15, 0, tzinfo=clock.WITA_TZ)
        assert simulated.utcoffset() == timedelta(hours=8)
    finally:
        clock.reset()

    real_now = clock.now()
    assert real_now != simulated
    assert real_now.utcoffset() == timedelta(hours=8)


def test_naive_input_is_treated_as_wita() -> None:
    naive = datetime(2026, 12, 16, 10, 15)
    assert clock.to_wita(naive) == datetime(2026, 12, 16, 10, 15, tzinfo=clock.WITA_TZ)
    try:
        assert clock.set_simulated_now(naive).isoformat() == "2026-12-16T10:15:00+08:00"
    finally:
        clock.reset()
