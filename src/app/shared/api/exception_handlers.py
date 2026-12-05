import logging
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse

from app.shared.domain.exceptions import AppException
from app.shared.infrastructure.logging import request_id_ctx

logger = logging.getLogger(__name__)


async def app_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Convert AppException subclasses into a uniform JSON error response with headers."""
    assert isinstance(exc, AppException)
    content: dict[str, Any] = {"error": exc.message}
    req_id = request_id_ctx.get()
    if req_id is not None:
        content["request_id"] = req_id
    return JSONResponse(
        status_code=exc.status_code,
        content=content,
        headers=exc.headers,
    )


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Log unexpected server errors and return a sanitized 500 JSON response."""
    logger.exception(
        "Unhandled exception during %s %s",
        request.method,
        request.url.path,
        exc_info=exc,
    )
    content: dict[str, Any] = {"error": "Internal server error."}
    req_id = request_id_ctx.get()
    if req_id is not None:
        content["request_id"] = req_id
    return JSONResponse(status_code=500, content=content)
