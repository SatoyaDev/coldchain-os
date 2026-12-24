from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Basis folder backend/ agar resolusi .env dan file config konsisten dari direktori kerja mana pun.
BACKEND_DIR = Path(__file__).resolve().parents[2]
DEFAULT_CORS_ORIGIN = "http://localhost:5173"


class Settings(BaseSettings):
    """Konfigurasi aplikasi backend yang dibaca dari environment / file .env."""

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "ColdChain OS API"
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/coldchain"
    cors_origins: str = ""
    gemini_api_key: str = ""
    gemini_model: str = ""
    # S5: sumber cuaca BMKG; {adm4} diisi dari YAML bmkg_fallback.adm4_code.
    bmkg_url_template: str = "https://www.bmkg.go.id/publik/cuaca/{adm4}"
    bmkg_cache_ttl_seconds: int = Field(default=3600, ge=0)
    # Matikan di server publik bila reset data tanpa autentikasi tidak diinginkan.
    enable_demo_reset: bool = True
    domain_params_path: Path = Path("config/domain_params.yaml")
    route_matrix_path: Path = Path("config/route_matrix.yaml")

    @property
    def normalized_database_url(self) -> str:
        """Memastikan skema URL PostgreSQL memakai driver psycopg v3."""
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url.removeprefix("postgres://")
        if url.startswith("postgresql://"):
            return "postgresql+psycopg://" + url.removeprefix("postgresql://")
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        """Menggabungkan origin lokal default dan origin tambahan dari env tanpa duplikat."""
        # Browser mengirim origin tanpa "/" di akhir.
        origins = [DEFAULT_CORS_ORIGIN]
        for item in self.cors_origins.split(","):
            cleaned = item.strip().rstrip("/")
            if cleaned and cleaned not in origins:
                origins.append(cleaned)
        return origins

    def _resolve_backend_path(self, path: Path) -> Path:
        if path.is_absolute():
            return path
        return (BACKEND_DIR / path).resolve()

    @property
    def resolved_domain_params_path(self) -> Path:
        """Path absolut ke backend/config/domain_params.yaml."""
        return self._resolve_backend_path(self.domain_params_path)

    @property
    def resolved_route_matrix_path(self) -> Path:
        """Path absolut ke backend/config/route_matrix.yaml."""
        return self._resolve_backend_path(self.route_matrix_path)


@lru_cache
def get_settings() -> Settings:
    """Mengembalikan instance Settings yang dicache."""
    return Settings()
