"""Tautan ``wa.me`` (tidak disimpan; dibangun saat serialisasi, kontrak §1)."""

from urllib.parse import quote


def whatsapp_url(phone: str, message: str) -> str:
    """Nomor ``08...`` dinormalisasi ke ``628...``."""
    digits = "".join(c for c in phone if c.isdigit())
    if digits.startswith("0"):
        digits = "62" + digits[1:]
    return f"https://wa.me/{digits}?text={quote(message)}"
