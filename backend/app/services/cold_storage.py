"""Keterisian cold storage dan peringatannya (BR-25).

``persen = (terpakai + dipesan) x 100 / kapasitas``. "Dipesan" = kg yang sudah diputuskan ke
cold storage tetapi belum tiba, termasuk yang belum masuk rencana. Dipakai oleh
``GET /api/environment``, peringatan rencana, dan rekomendasi alokasi (yang terakhir
mengecualikan batch yang sedang dinilai).

Perencana (``planning.py``) sengaja memakai hitungan lain untuk *membagi ruang*: terpakai +
muatan yang benar-benar ada di rencana. Batch yang ditolak karena penuh tetap "dipesan" di
peringatan, tetapi tidak memakan ruang rencana; kalau ikut dihitung, batch lain yang masih
muat akan ikut tertolak.
"""

from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.params import load_domain_config
from app.models import ColdStorage
from app.repositories import batch as batch_repo
from app.services.stock import kg


def capacity_warning(db: Session, cs: ColdStorage) -> str | None:
    """Teks peringatan, atau ``None`` bila masih di bawah ambang YAML."""
    total = kg(cs.capacity_total_kg)
    taken = kg(cs.capacity_used_kg) + kg(batch_repo.booked_for_cold_storage(db))
    percent = taken * 100 / total
    if percent < load_domain_config().planning.cold_storage_warning_percent:
        return None
    shown = f"{float(percent):.0f}% terpakai atau sudah dipesan"
    if taken >= total:
        return (
            f"Penyimpanan cold storage penuh: {shown}. "
            "Batch baru tidak akan diangkut ke cold storage."
        )
    free = max(total - taken, Decimal("0"))
    return f"Penyimpanan cold storage hampir penuh: {shown} (sisa {float(free):g} kg)."
