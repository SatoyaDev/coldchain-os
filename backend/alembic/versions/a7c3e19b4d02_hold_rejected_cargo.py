"""Muatan rencana yang ditolak pengelola ditahan.

Revision ID: a7c3e19b4d02
Revises: e52a9c7d3b10
"""

import sqlalchemy as sa
from alembic import op

revision = "a7c3e19b4d02"
down_revision = "e52a9c7d3b10"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "trip_recommendations",
        sa.Column("holds_cargo", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    with op.batch_alter_table("trip_recommendations") as batch_op:
        batch_op.drop_column("holds_cargo")
