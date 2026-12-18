from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Skema respons endpoint GET /api/health sesuai API_CONTRACT.md bagian 5.18."""

    status: Literal["ok", "degraded"]
    database: Literal["ok", "unavailable"]
    llm: Literal["ok", "unavailable"]
    bmkg: Literal["ok", "fallback"]
