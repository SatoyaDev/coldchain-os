from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.config import BACKEND_DIR, Settings


def test_config_yaml_paths_resolve_relative_to_backend(monkeypatch, tmp_path: Path) -> None:
    """Path YAML config harus tetap mengarah ke backend/config meski cwd berbeda."""
    monkeypatch.chdir(tmp_path)
    settings = Settings(_env_file=None)

    assert settings.resolved_domain_params_path == BACKEND_DIR / "config" / "domain_params.yaml"
    assert settings.resolved_route_matrix_path == BACKEND_DIR / "config" / "route_matrix.yaml"
    assert settings.resolved_domain_params_path.is_file()
    assert settings.resolved_route_matrix_path.is_file()


def test_gemini_model_defaults_to_empty(monkeypatch) -> None:
    """2A: tidak ada model LLM bawaan sebelum S8."""
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    assert Settings(_env_file=None).gemini_model == ""


@pytest.mark.parametrize("scheme", ["postgres://", "postgresql://"])
def test_database_url_is_normalized_to_psycopg(scheme: str) -> None:
    settings = Settings(_env_file=None, database_url=f"{scheme}u:p@host/db")
    assert settings.normalized_database_url == "postgresql+psycopg://u:p@host/db"


def test_cors_origins_drop_trailing_slash_and_duplicates() -> None:
    settings = Settings(
        _env_file=None,
        cors_origins="https://a.test/, https://a.test ,http://localhost:5173/",
    )
    assert settings.cors_origin_list == ["http://localhost:5173", "https://a.test"]


def test_negative_bmkg_cache_ttl_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, bmkg_cache_ttl_seconds=-1)
    assert Settings(_env_file=None, bmkg_cache_ttl_seconds=0).bmkg_cache_ttl_seconds == 0


def test_demo_reset_is_enabled_by_default(monkeypatch) -> None:
    monkeypatch.delenv("ENABLE_DEMO_RESET", raising=False)
    assert Settings(_env_file=None).enable_demo_reset is True
    assert Settings(_env_file=None, enable_demo_reset=False).enable_demo_reset is False
