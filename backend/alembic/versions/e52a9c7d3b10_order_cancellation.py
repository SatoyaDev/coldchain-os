"""pembatalan pesanan: status DIBATALKAN, cancelled_at, cancel_reason

Revision ID: e52a9c7d3b10
Revises: d41f7a2c9e15
"""

import sqlalchemy as sa

from alembic import op

revision: str = "e52a9c7d3b10"
down_revision: str | None = "d41f7a2c9e15"
branch_labels = None
depends_on = None

_OLD = ("MENUNGGU_NEGOSIASI", "SEDANG_DISIAPKAN", "SIAP_DIKIRIM", "SEDANG_DIKIRIM", "SELESAI")
_NEW = (*_OLD, "DIBATALKAN")


def _check(values: tuple[str, ...]) -> str:
    return "delivery_status IN ({})".format(", ".join(f"'{v}'" for v in values))


def upgrade() -> None:
    with op.batch_alter_table("orders") as batch:
        batch.drop_constraint("delivery_status_enum", type_="check")
        batch.create_check_constraint("delivery_status_enum", _check(_NEW))
        batch.add_column(sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("cancel_reason", sa.String(length=500), nullable=True))


def downgrade() -> None:
    # Gagal bila masih ada pesanan DIBATALKAN: sengaja, agar datanya tidak diubah diam-diam.
    with op.batch_alter_table("orders") as batch:
        batch.drop_column("cancel_reason")
        batch.drop_column("cancelled_at")
        batch.drop_constraint("delivery_status_enum", type_="check")
        batch.create_check_constraint("delivery_status_enum", _check(_OLD))
