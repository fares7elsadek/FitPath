"""Async httpx transport routing ats-scrapers requests through FitPath's OutboundHttpClient."""

import httpx

from app.modules.sources.domain.providers.base import ProviderContext

_HOP_BY_HOP_HEADERS = frozenset(
    {
        "host",
        "content-length",
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailers",
        "transfer-encoding",
        "upgrade",
    }
)


class FitPathHttpxTransport(httpx.AsyncBaseTransport):
    """Bridge httpx.AsyncClient calls from ats-scrapers onto FitPath's OutboundHttpClient.

    Enforces SSRF validation on every request (including redirect hops handled by
    ats-scrapers's own httpx client), applies per-host rate limiting, and increments
    ``ctx.http_requests`` for accurate ``ScanRun`` metrics.
    """

    def __init__(
        self,
        ctx: ProviderContext,
        *,
        validate_ssrf: bool = True,
        resolve_host: bool = True,
    ) -> None:
        self._ctx = ctx
        self._validate_ssrf = validate_ssrf
        self._resolve_host = resolve_host

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        body = await request.aread()

        forwarded_headers = {
            key: value
            for key, value in request.headers.items()
            if key.lower() not in _HOP_BY_HOP_HEADERS
        }

        self._ctx.http_requests += 1

        response = await self._ctx.http_client.request(
            request.method,
            str(request.url),
            headers=forwarded_headers or None,
            content=body if body else None,
            validate_ssrf=self._validate_ssrf,
            resolve_host=self._resolve_host,
            follow_redirects=False,
        )

        response_headers = {
            key: value
            for key, value in response.headers.items()
            if key.lower() not in {
                "content-encoding",
                "content-length",
                "transfer-encoding",
            }
        }

        return httpx.Response(
            status_code=response.status_code,
            headers=response_headers,
            content=response.content,
            request=request,
        )

    async def aclose(self) -> None:
        # OutboundHttpClient lifecycle is owned by the application/worker runtime.
        return None
