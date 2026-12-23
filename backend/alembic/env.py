from logging.config import fileConfig

from sqlalchemy import create_engine, pool

import app.models  # noqa: F401 - daftarkan seluruh 14 model ORM ke Base.metadata
from alembic import context
from app.core.config import get_settings
from app.core.database import Base

# Objek konfigurasi Alembic untuk membaca nilai dari alembic.ini.
config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Metadata seluruh model ORM (14 tabel); model didaftarkan lewat `import app.models` di atas.
target_metadata = Base.metadata


def _get_database_url() -> str:
    """Mengambil URL database ter-normalisasi dari konfigurasi aplikasi."""
    return get_settings().normalized_database_url


def run_migrations_offline() -> None:
    """Menjalankan migrasi pada mode offline tanpa membuka koneksi DB langsung."""
    url = _get_database_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Menjalankan migrasi pada mode online menggunakan engine dari config aplikasi."""
    connectable = create_engine(
        _get_database_url(),
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
