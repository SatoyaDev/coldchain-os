from pathlib import Path

from app.core.config import BACKEND_DIR, Settings


def test_config_yaml_paths_resolve_relative_to_backend(monkeypatch, tmp_path: Path) -> None:
    """Path YAML config harus tetap mengarah ke backend/config meski cwd berbeda."""
    monkeypatch.chdir(tmp_path)
    settings = Settings(_env_file=None)

    assert settings.resolved_domain_params_path == BACKEND_DIR / "config" / "domain_params.yaml"
    assert settings.resolved_route_matrix_path == BACKEND_DIR / "config" / "route_matrix.yaml"
    assert settings.resolved_domain_params_path.is_file()
    assert settings.resolved_route_matrix_path.is_file()
