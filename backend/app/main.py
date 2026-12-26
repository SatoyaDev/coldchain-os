import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.batches import router as batches_router
from app.api.catalog import router as catalog_router
from app.api.demo import router as demo_router
from app.api.environment import router as environment_router
from app.api.health import router as health_router
from app.api.master import router as master_router
from app.api.operations import router as operations_router
from app.api.orders import router as orders_router
from app.api.recommendations import router as recommendations_router
from app.api.reports import router as reports_router
from app.api.simulate import router as simulate_router
from app.core.config import get_settings
from app.domain.errors import DomainRuleError
from app.services.errors import InputError, NotFoundError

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

    def _fixed_status(status_code: int):
        async def handler(_request: Request, exc: Exception) -> JSONResponse:
            return JSONResponse(status_code=status_code, content={"detail": str(exc)})

        return handler

    application.add_exception_handler(DomainRuleError, _fixed_status(400))
    application.add_exception_handler(NotFoundError, _fixed_status(404))
    application.add_exception_handler(InputError, _fixed_status(422))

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
    for router in (
        health_router,
        batches_router,
        environment_router,
        simulate_router,
        master_router,
        demo_router,
        catalog_router,
        orders_router,
        reports_router,
        recommendations_router,
        operations_router,
    ):
        application.include_router(router, prefix="/api")

    return application


app = create_app()
