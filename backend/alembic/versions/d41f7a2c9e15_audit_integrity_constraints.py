"""Integritas audit S2-S5: order_item_id, unik alokasi, indeks FK, CHECK (4A, 9B, S5-01)

Revision ID: d41f7a2c9e15
Revises: bc87db70b32c
Create Date: 2026-12-24

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d41f7a2c9e15"
down_revision: str | None = "bc87db70b32c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_INDEXES: dict[str, tuple[str, ...]] = {
    "ai_tool_logs": ("trip_recommendation_id",),
    "batch_weight_logs": (
        "batch_id",
        "order_id",
        "order_item_id",
        "trip_stop_cargo_id",
        "trip_stop_id",
    ),
    "batches": ("cold_storage_id", "farmer_id", "trip_recommendation_id"),
    "buyers": ("default_location_id",),
    "cold_storages": ("location_id",),
    "order_item_allocations": ("batch_id", "order_item_id"),
    "order_items": ("order_id",),
    "orders": ("buyer_id", "delivery_location_id", "trip_recommendation_id"),
    "trip_recommendations": ("vehicle_id",),
    "trip_stop_cargos": ("batch_id", "order_id", "trip_stop_id"),
    "trip_stops": ("location_id", "trip_recommendation_id"),
}

_CHECKS: dict[str, tuple[tuple[str, str], ...]] = {
    "batches": (
        (
            "ck_batches_maturity_percent_range",
            "maturity_percent_assumption IS NULL OR maturity_percent_assumption BETWEEN 0 AND 100",
        ),
    ),
    "order_items": (
        ("ck_order_items_actual_le_qty", "actual_qty_kg IS NULL OR actual_qty_kg <= qty_kg"),
    ),
    "trip_stop_cargos": (
        ("ck_trip_stop_cargos_actual_le_qty", "actual_qty_kg IS NULL OR actual_qty_kg <= qty_kg"),
    ),
    "trip_recommendations": (
        ("ck_trip_rec_outbound_util_range", "outbound_load_utilization_percent BETWEEN 0 AND 100"),
        ("ck_trip_rec_return_util_range", "return_load_utilization_percent BETWEEN 0 AND 100"),
        (
            "ck_trip_rec_savings_range",
            "savings_vs_separate_trips_percent IS NULL "
            "OR savings_vs_separate_trips_percent BETWEEN 0 AND 100",
        ),
    ),
}

# Hanya PostgreSQL: NUMERIC di SQLite adalah float, sehingga 10.15 - 9.85 != 0.30 (S5-01).
_EXACT_CHECKS: tuple[tuple[str, str, str], ...] = (
    (
        "ck_weight_logs_shrinkage_exact",
        "batch_weight_logs",
        "shrinkage_kg = expected_kg - actual_kg",
    ),
    (
        "ck_batches_parts_le_weight",
        "batches",
        "available_kg + total_shrinkage_kg + total_offline_sold_kg <= weight_kg",
    ),
)


def upgrade() -> None:
    with op.batch_alter_table("batch_weight_logs") as batch:
        batch.add_column(sa.Column("order_item_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            "fk_batch_weight_logs_order_item_id", "order_items", ["order_item_id"], ["id"]
        )
    with op.batch_alter_table("order_item_allocations") as batch:
        batch.create_unique_constraint(
            "uq_order_item_alloc_item_batch", ["order_item_id", "batch_id"]
        )
    for table, checks in _CHECKS.items():
        with op.batch_alter_table(table) as batch:
            for name, condition in checks:
                batch.create_check_constraint(name, condition)
    for table, columns in _INDEXES.items():
        for column in columns:
            op.create_index(f"ix_{table}_{column}", table, [column])
    if op.get_bind().dialect.name == "postgresql":
        for name, table, condition in _EXACT_CHECKS:
            op.create_check_constraint(name, table, condition)


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        for name, table, _ in _EXACT_CHECKS:
            op.drop_constraint(name, table, type_="check")
    for table, columns in _INDEXES.items():
        for column in columns:
            op.drop_index(f"ix_{table}_{column}", table_name=table)
    for table, checks in _CHECKS.items():
        with op.batch_alter_table(table) as batch:
            for name, _ in checks:
                batch.drop_constraint(name, type_="check")
    with op.batch_alter_table("order_item_allocations") as batch:
        batch.drop_constraint("uq_order_item_alloc_item_batch", type_="unique")
    with op.batch_alter_table("batch_weight_logs") as batch:
        batch.drop_constraint("fk_batch_weight_logs_order_item_id", type_="foreignkey")
        batch.drop_column("order_item_id")
