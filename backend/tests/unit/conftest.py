"""Fixture bersama untuk tes domain (S2/S3): konfigurasi domain dari YAML asli."""

import pytest

from app.core.params import clear_params_cache, load_domain_config
from app.domain.config import DomainConfig


@pytest.fixture
def cfg() -> DomainConfig:
    """Konfigurasi domain beku yang dibangun dari backend/config/domain_params.yaml."""
    clear_params_cache()
    return load_domain_config()
