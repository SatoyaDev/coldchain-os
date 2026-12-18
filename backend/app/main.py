import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.health import router as health_router
from app.core.config import get_settings

logger = logging.getLogger(__name__)


def _format_validation_error(exc: RequestValidationError) -> str:
    """Mengubah daftar error validasi Pydantic menjadi satu kalimat Bahasa Indonesia."""
    errors = exc.errors()
    if not errors:
        return "Data permintaan tidak valid."

    first = errors[0]
    loc_parts = [str(part) for part in first.get("loc", ()) if part != "body"]
    field_name = ".".join(loc_parts) if loc_parts else "input"
    message = str(first.get("msg", "nilai tidak valid"))
    return f"Input tidak valid pada '{field_name}': {message}."


def register_exception_handlers(application: FastAPI) -> None:
    """Memastikan seluruh error HTTP, validasi 422, dan error internal memakai format seragam."""

    @application.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        _request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        detail = exc.detail
        if exc.status_code == 404 and detail == "Not Found":
            detail = "Endpoint atau data tidak ditemukan."
        elif not isinstance(detail, str):
            detail = str(detail)
        return JSONResponse(status_code=exc.status_code, content={"detail": detail})

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={"detail": _format_validation_error(exc)},
        )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(
        _request: Request,
        exc: Exception,
    ) -> JSONResponse:
        logger.exception("Terjadi error tak terduga saat memproses request: %s", exc)
        return JSONResponse(
            status_code=500,
            content={"detail": "Terjadi kesalahan internal pada server."},
        )


def create_app() -> FastAPI:
    """Membangun instance FastAPI lengkap dengan CORS, exception handler, dan router."""
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(application)
    application.include_router(health_router, prefix="/api")

    return application


app = create_app()
