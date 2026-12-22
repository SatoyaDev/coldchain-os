"""Galat aturan bisnis dari lapisan domain.

``DomainRuleError`` adalah ``ValueError`` berpesan Bahasa Indonesia. Lapisan service/API
menerjemahkannya menjadi respons ``400`` berbentuk ``{"detail": "<pesan>"}`` (kontrak §1).
"""


class DomainRuleError(ValueError):
    """Pelanggaran aturan bisnis (BR-xx); pesannya siap ditampilkan ke pengguna."""
