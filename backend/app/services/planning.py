"""Kait rencana pengiriman otomatis (BR-25). Perencana dibangun di S7; di S4 belum ada aksi."""

from sqlalchemy.orm import Session


def request_auto_plan(db: Session, trigger: str) -> None:
    """Dipanggil setelah keputusan alokasi, advance-time, dan demo/reset. No-op sampai S7."""
