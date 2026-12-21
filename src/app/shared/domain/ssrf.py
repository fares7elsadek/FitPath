from collections.abc import Callable
import ipaddress
import socket
from urllib.parse import urlparse

from app.shared.domain.exceptions import ValidationException

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
HostResolver = Callable[[str], list[str]]

_BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "metadata.google.internal",
        "metadata",
    }
)


def is_public_ip(ip_str: str) -> bool:
    """Return True only if the parsed IP is globally routable (not private/loopback/etc.)."""
    try:
        addr: IPAddress = ipaddress.ip_address(ip_str)
    except ValueError:
        return False

    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped

    return bool(
        addr.is_global
        and not addr.is_private
        and not addr.is_loopback
        and not addr.is_link_local
        and not addr.is_multicast
        and not addr.is_reserved
        and not addr.is_unspecified
    )


def default_host_resolver(hostname: str) -> list[str]:
    """Resolve a hostname to a list of IP strings via system DNS."""
    infos = socket.getaddrinfo(hostname, None, type=socket.SOCK_STREAM)
    return list({str(info[4][0]) for info in infos})


def validate_outbound_url(
    url: str,
    *,
    resolve_host: bool = True,
    resolver: HostResolver | None = None,
) -> str:
    """Validate that a URL is safe to request from the server (SSRF protection).

    Rejects non-http(s) schemes, credentials in URLs, localhost/metadata hostnames,
    literal private/loopback/link-local IPs, and hostnames that resolve to non-public IPs.
    """
    parsed = urlparse(url.strip())

    if parsed.scheme.lower() not in {"http", "https"}:
        raise ValidationException("URL must use http or https scheme.")

    if not parsed.hostname:
        raise ValidationException("URL must contain a valid hostname.")

    if parsed.username or parsed.password:
        raise ValidationException("URL must not contain embedded credentials.")

    hostname = parsed.hostname.lower().rstrip(".")
    if (
        hostname in _BLOCKED_HOSTNAMES
        or hostname.endswith(".local")
        or hostname.endswith(".internal")
    ):
        raise ValidationException(f"Target host '{hostname}' is not allowed.")

    # Check if hostname is already an IP literal
    try:
        ipaddress.ip_address(hostname)
    except ValueError:
        is_ip_literal = False
    else:
        is_ip_literal = True

    if is_ip_literal:
        if not is_public_ip(hostname):
            raise ValidationException(f"Target IP '{hostname}' is not publicly routable.")
        return url.strip()

    if resolve_host:
        resolve_fn = resolver or default_host_resolver
        try:
            resolved_ips = resolve_fn(hostname)
        except OSError as exc:
            raise ValidationException(f"Could not resolve target host '{hostname}'.") from exc

        if not resolved_ips:
            raise ValidationException(f"Target host '{hostname}' resolved to no addresses.")

        for ip_str in resolved_ips:
            if not is_public_ip(ip_str):
                raise ValidationException(
                    f"Target host '{hostname}' resolves to a non-public IP address."
                )

    return url.strip()
