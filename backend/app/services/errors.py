"""Error service yang dipetakan ke HTTP di ``app/main.py`` (kontrak §1).

Aturan bisnis (400) memakai ``app.domain.errors.DomainRuleError``; dua kelas di sini untuk
404 (data tidak ada) dan 422 (masukan tidak valid yang tidak bisa dicek Pydantic).
"""


class NotFoundError(Exception):
    """Data tidak ditemukan (HTTP 404)."""


class InputError(ValueError):
    """Masukan tidak valid (HTTP 422)."""
