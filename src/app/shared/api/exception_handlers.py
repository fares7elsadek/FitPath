from fastapi import Request
from fastapi.responses import JSONResponse
from ..domain.exceptions import AppException

async def app_exception_handler(request: Request, exc: AppException) -> JSONResponse:
    """Convert AppException subclasses into a uniform JSON error response."""
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.message},
    )