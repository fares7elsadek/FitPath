from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

_STRIPPED_PARAMS = frozenset(
    {
        "ref",
        "source",
        "src",
        "gh_src",
        "lever-source",
        "lever-origin",
        "lever-via",
        "fbclid",
        "gclid",
        "mc_cid",
        "mc_eid",
        "referral",
        "trk",
        "trkid",
        "refid",
        "referrer",
    }
)


def normalize_posting_url(url: str) -> str:
    """Canonicalize a job posting URL for cross-source deduplication.

    Lowercases scheme and host, strips default ports, fragments, trailing slashes,
    and known tracking query parameters while preserving job-identifying query
    parameters such as ``gh_jid`` and ``ashby_jid``.
    """
    raw = url.strip()
    if not raw:
        return ""

    parts = urlsplit(raw)
    scheme = parts.scheme.lower() or "https"
    hostname = (parts.hostname or "").lower()
    port = parts.port
    if (scheme == "https" and port == 443) or (scheme == "http" and port == 80):
        netloc = hostname
    elif port is not None:
        netloc = f"{hostname}:{port}"
    else:
        netloc = hostname

    path = parts.path.rstrip("/") or "/"

    kept_params: list[tuple[str, str]] = []
    if parts.query:
        for key, value in parse_qsl(parts.query, keep_blank_values=False):
            low = key.lower()
            if low.startswith("utm_") or low in _STRIPPED_PARAMS:
                continue
            kept_params.append((key, value))
    kept_params.sort(key=lambda item: (item[0].lower(), item[1]))
    query = urlencode(kept_params)

    return urlunsplit((scheme, netloc, path, query, ""))
