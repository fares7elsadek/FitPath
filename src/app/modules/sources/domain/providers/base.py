from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, ClassVar, Protocol

import httpx
from pydantic import BaseModel

from app.modules.sources.domain.entities.posting_dto import (
    NormalizedPosting,
    RawPosting,
)
from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.shared.infrastructure.http_client import OutboundHttpClient


class ProviderError(Exception):
    """Base error raised by job source providers."""


class ProviderHttpError(ProviderError):
    """Raised when an ATS endpoint returns an unexpected HTTP status."""

    def __init__(self, message: str, status_code: int | None = None) -> None:
        self.status_code = status_code
        super().__init__(message)


class ProviderPayloadError(ProviderError):
    """Raised when an ATS response body cannot be validated against expected schema."""


@dataclass
class ProviderContext:
    http_client: OutboundHttpClient
    provider_state: dict[str, Any] = field(default_factory=dict)
    http_requests: int = 0

    async def get(
        self,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        validate_ssrf: bool = False,
        resolve_host: bool = True,
        follow_redirects: bool = True,
    ) -> httpx.Response:
        self.http_requests += 1
        return await self.http_client.get(
            url,
            params=params,
            headers=headers,
            validate_ssrf=validate_ssrf,
            resolve_host=resolve_host,
            follow_redirects=follow_redirects,
        )


class JobSourceProvider(Protocol):
    kind: ClassVar[ProviderKind]
    config_model: ClassVar[type[BaseModel]]

    def build_provider_key(self, config: BaseModel) -> str: ...

    def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]: ...

    def normalize(self, raw: RawPosting) -> NormalizedPosting: ...
