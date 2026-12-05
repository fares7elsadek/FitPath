from http import HTTPStatus
from uuid import UUID


class AppException(Exception):
    """Base exception for application-level errors."""

    def __init__(
        self,
        message: str,
        status_code: int = HTTPStatus.INTERNAL_SERVER_ERROR,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.message = message
        self.status_code = int(status_code)
        self.headers = headers
        super().__init__(message)


class NotFoundException(AppException):
    """Resource not found (404)."""

    def __init__(self, resource: str, identifier: str | int | UUID) -> None:
        super().__init__(
            message=f"{resource} '{identifier}' not found.",
            status_code=HTTPStatus.NOT_FOUND,
        )


class ValidationException(AppException):
    """Client-provided data is invalid (422)."""

    def __init__(self, message: str = "Invalid request data.") -> None:
        super().__init__(
            message=message,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
        )


class DuplicateException(AppException):
    """Resource already exists (409)."""

    def __init__(self, resource: str, identifier: str | int | UUID) -> None:
        super().__init__(
            message=f"{resource} '{identifier}' already exists.",
            status_code=HTTPStatus.CONFLICT,
        )


class UnauthorizedException(AppException):
    """User is not authenticated (401)."""

    def __init__(self, message: str = "Could not validate credentials.") -> None:
        super().__init__(
            message=message,
            status_code=HTTPStatus.UNAUTHORIZED,
            headers={"WWW-Authenticate": "Bearer"},
        )


class ForbiddenException(AppException):
    """User is authenticated but not authorized (403)."""

    def __init__(
        self,
        message: str = "You don't have permission to access this resource.",
    ) -> None:
        super().__init__(
            message=message,
            status_code=HTTPStatus.FORBIDDEN,
        )


class TooManyRequestsException(AppException):
    """Rate limit or temporary lockout exceeded (429)."""

    def __init__(
        self,
        message: str = "Too many requests. Please try again later.",
        retry_after_seconds: int | None = None,
    ) -> None:
        headers: dict[str, str] | None = None
        if retry_after_seconds is not None:
            headers = {"Retry-After": str(max(1, retry_after_seconds))}
        super().__init__(
            message=message,
            status_code=HTTPStatus.TOO_MANY_REQUESTS,
            headers=headers,
        )
