import asyncio
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
import logging
import random
from typing import Any
from urllib.parse import urljoin, urlparse

from aiolimiter import AsyncLimiter
import httpx

from app.shared.domain.ssrf import HostResolver, validate_outbound_url

logger = logging.getLogger(__name__)

_RETRYABLE_STATUS_CODES = frozenset({429, 500, 502, 503, 504})
_REDIRECT_STATUS_CODES = frozenset({301, 302, 303, 307, 308})
_MAX_REDIRECTS = 5


def parse_retry_after(header_value: str | None) -> float | None:
    """Parse HTTP Retry-After header (seconds or HTTP-date) into delay seconds."""
    if not header_value:
        return None
    stripped = header_value.strip()
    if stripped.isdigit():
        return max(0.0, float(int(stripped)))
    try:
        dt = parsedate_to_datetime(stripped)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return max(0.0, (dt - datetime.now(UTC)).total_seconds())
    except (TypeError, ValueError):
        return None


class OutboundHttpClient:
    """Shared async HTTP client with per-host rate limiting, retries, and SSRF protection."""

    def __init__(
        self,
        *,
        client: httpx.AsyncClient | None = None,
        timeout_seconds: float = 20.0,
        max_retries: int = 3,
        rate_limit_per_second: float = 2.0,
        user_agent: str = "FitPathBot/0.1",
        base_backoff_seconds: float = 0.5,
        max_backoff_seconds: float = 10.0,
        resolver: HostResolver | None = None,
    ) -> None:
        self._owns_client = client is None
        self._client = client or httpx.AsyncClient(
            timeout=httpx.Timeout(timeout_seconds),
            headers={"User-Agent": user_agent},
            follow_redirects=False,
        )
        self._max_retries = max_retries
        self._rate_limit_per_second = rate_limit_per_second
        self._base_backoff_seconds = base_backoff_seconds
        self._max_backoff_seconds = max_backoff_seconds
        self._resolver = resolver
        self._limiters: dict[str, AsyncLimiter] = {}

    def _limiter_for(self, url: str) -> AsyncLimiter:
        host = (urlparse(url).hostname or "").lower()
        limiter = self._limiters.get(host)
        if limiter is None:
            limiter = AsyncLimiter(max_rate=max(1.0, self._rate_limit_per_second), time_period=1.0)
            self._limiters[host] = limiter
        return limiter

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def request(
        self,
        method: str,
        url: str,
        *,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        content: bytes | str | None = None,
        validate_ssrf: bool = False,
        resolve_host: bool = True,
        follow_redirects: bool = True,
    ) -> httpx.Response:
        """Perform an HTTP request with rate limiting, retries, and optional SSRF checking."""
        current_url = url
        current_params = params
        current_content = content

        for _hop in range(_MAX_REDIRECTS + 1):
            if validate_ssrf:
                validate_outbound_url(
                    current_url,
                    resolve_host=resolve_host,
                    resolver=self._resolver,
                )

            response = await self._request_with_retry(
                method,
                current_url,
                params=current_params,
                headers=headers,
                content=current_content,
            )

            if (
                follow_redirects
                and response.status_code in _REDIRECT_STATUS_CODES
                and "location" in response.headers
            ):
                current_url = urljoin(current_url, response.headers["location"])
                current_params = None
                if response.status_code == 303:
                    method = "GET"
                    current_content = None
                continue

            return response

        raise httpx.TooManyRedirects(f"Exceeded {_MAX_REDIRECTS} redirects for {url}")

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
        return await self.request(
            "GET",
            url,
            params=params,
            headers=headers,
            validate_ssrf=validate_ssrf,
            resolve_host=resolve_host,
            follow_redirects=follow_redirects,
        )

    async def _request_with_retry(
        self,
        method: str,
        url: str,
        *,
        params: dict[str, Any] | None,
        headers: dict[str, str] | None,
        content: bytes | str | None = None,
    ) -> httpx.Response:
        limiter = self._limiter_for(url)
        last_exc: Exception | None = None

        for attempt in range(self._max_retries + 1):
            async with limiter:
                try:
                    response = await self._client.request(
                        method,
                        url,
                        params=params,
                        headers=headers,
                        content=content,
                    )
                except httpx.TransportError as exc:
                    last_exc = exc
                    if attempt >= self._max_retries:
                        raise
                    delay = self._compute_backoff(attempt)
                    logger.warning(
                        "HTTP transport error for %s %s (attempt %d/%d): %s; retrying in %.2fs",
                        method,
                        url,
                        attempt + 1,
                        self._max_retries + 1,
                        exc,
                        delay,
                    )
                    await asyncio.sleep(delay)
                    continue

            if response.status_code not in _RETRYABLE_STATUS_CODES:
                return response

            if attempt >= self._max_retries:
                return response

            retry_after = parse_retry_after(response.headers.get("Retry-After"))
            delay = (
                min(retry_after, self._max_backoff_seconds)
                if retry_after is not None
                else self._compute_backoff(attempt)
            )
            logger.warning(
                "Retryable HTTP %d for %s %s (attempt %d/%d); retrying in %.2fs",
                response.status_code,
                method,
                url,
                attempt + 1,
                self._max_retries + 1,
                delay,
            )
            await asyncio.sleep(delay)

        assert last_exc is not None  # pragma: no cover
        raise last_exc

    def _compute_backoff(self, attempt: int) -> float:
        exp_delay = min(self._base_backoff_seconds * (2**attempt), self._max_backoff_seconds)
        jitter = random.uniform(0.0, exp_delay * 0.25)
        return float(exp_delay + jitter)
