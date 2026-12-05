
from uuid import UUID

from fastapi import status


class AppException(Exception):
    """Base exception for application-level errors."""

    def __init__(
        self,
        message: str,
        status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR,
        headers: dict[str, str] | None = None,
    ):
        self.message = message
        self.status_code = status_code
        self.headers = headers

        super().__init__(message)


class NotFoundException(AppException):
    """Resource not found (404)."""

    def __init__(
        self,
        resource: str,
        identifier: str | int | UUID,
    ):
        super().__init__(
            message=f"{resource} '{identifier}' not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )


class ValidationException(AppException):
    """Client-provided data is invalid (422)."""

    def __init__(self, message: str = "Invalid request data."):
        super().__init__(
            message=message,
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )


class DuplicateException(AppException):
    """Resource already exists (409)."""

    def __init__(
        self,
        resource: str,
        identifier: str | int | UUID,
    ):
        super().__init__(
            message=f"{resource} '{identifier}' already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )


class UnauthorizedException(AppException):
    """User is not authenticated (401)."""

    def __init__(
        self,
        message: str = "Could not validate credentials.",
    ):
        super().__init__(
            message=message,
            status_code=status.HTTP_401_UNAUTHORIZED,
            headers={"WWW-Authenticate": "Bearer"},
        )


class ForbiddenException(AppException):
    """User is authenticated but not authorized (403)."""

    def __init__(
        self,
        message: str = "You don't have permission to access this resource.",
    ):
        super().__init__(
            message=message,
            status_code=status.HTTP_403_FORBIDDEN,
        )
