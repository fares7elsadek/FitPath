import httpx
import pytest
import respx

from app.shared.domain.exceptions import ValidationException
from app.shared.domain.ssrf import is_public_ip, validate_outbound_url
from app.shared.infrastructure.http_client import OutboundHttpClient


@pytest.mark.parametrize(
    ("ip", "expected"),
    [
        ("8.8.8.8", True),
        ("1.1.1.1", True),
        ("127.0.0.1", False),
        ("10.0.0.5", False),
        ("172.16.0.1", False),
        ("192.168.1.1", False),
        ("169.254.169.254", False),
        ("0.0.0.0", False),
        ("::1", False),
        ("fe80::1", False),
        ("::ffff:127.0.0.1", False),
        ("not-an-ip", False),
    ],
)
def test_is_public_ip(ip: str, expected: bool) -> None:
    assert is_public_ip(ip) is expected


@pytest.mark.parametrize(
    "bad_url",
    [
        "file:///etc/passwd",
        "ftp://example.com/jobs",
        "http://localhost:8000/admin",
        "https://metadata.google.internal/computeMetadata/v1/",
        "https://service.internal/jobs",
        "https://printer.local/jobs",
        "https://127.0.0.1/jobs",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.1/jobs",
        "https://user:pass@example.com/jobs",
        "https://",
    ],
)
def test_validate_outbound_url_blocks_unsafe_targets(bad_url: str) -> None:
    with pytest.raises(ValidationException):
        validate_outbound_url(bad_url, resolve_host=False)


def test_validate_outbound_url_checks_dns_resolution() -> None:
    assert (
        validate_outbound_url(
            "https://careers.example.com/jobs",
            resolver=lambda _: ["93.184.216.34"],
        )
        == "https://careers.example.com/jobs"
    )

    with pytest.raises(ValidationException, match="non-public IP"):
        validate_outbound_url(
            "https://rebind.example.com/jobs",
            resolver=lambda _: ["93.184.216.34", "127.0.0.1"],
        )


@respx.mock
async def test_http_client_blocks_redirect_to_private_ip() -> None:
    respx.get("https://public.example.com/careers").mock(
        return_value=httpx.Response(
            302,
            headers={"Location": "http://169.254.169.254/latest/meta-data/"},
        )
    )
    client = OutboundHttpClient(
        max_retries=0,
        resolver=lambda host: ["93.184.216.34"] if host == "public.example.com" else ["127.0.0.1"],
    )
    try:
        with pytest.raises(ValidationException, match="not publicly routable"):
            await client.get("https://public.example.com/careers", validate_ssrf=True)
    finally:
        await client.aclose()
