from http import HTTPStatus
from typing import Protocol

from app.modules.applications.domain.entities.application_entity import DocumentType
from app.shared.domain.exceptions import AppException


class DocumentRenderError(AppException):
    """Raised when RenderCV or Typst fails to validate/compile a document."""

    def __init__(self, message: str) -> None:
        super().__init__(
            message=message,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
        )


class DocumentRenderer(Protocol):
    async def render_pdf(self, *, yaml_content: str, doc_type: DocumentType) -> bytes: ...
