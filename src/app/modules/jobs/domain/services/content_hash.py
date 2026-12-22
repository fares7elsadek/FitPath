from decimal import Decimal
import hashlib
import re

_WS_RE = re.compile(r"\s+")


def compute_content_hash(
    *,
    title_normalized: str,
    location_keys: list[str],
    work_mode: str | None,
    employment_type: str | None,
    description_text: str,
    salary_min: Decimal | None = None,
    salary_max: Decimal | None = None,
    salary_currency: str | None = None,
) -> str:
    """Compute a deterministic SHA-256 hash over material job fields.

    Excludes volatile metadata such as ``published_at``, tracking URLs, and raw
    JSON key ordering so unchanged postings do not trigger unnecessary updates
    or re-evaluations.
    """
    collapsed_desc = _WS_RE.sub(" ", (description_text or "").strip()).lower()
    sorted_locs = "|".join(sorted(set(location_keys)))
    parts = [
        title_normalized.strip().lower(),
        sorted_locs,
        (work_mode or "").strip().lower(),
        (employment_type or "").strip().lower(),
        str(salary_min) if salary_min is not None else "",
        str(salary_max) if salary_max is not None else "",
        (salary_currency or "").strip().upper(),
        collapsed_desc,
    ]
    payload = "\x1f".join(parts).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()
