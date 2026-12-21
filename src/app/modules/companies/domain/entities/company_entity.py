from datetime import UTC, datetime
import re
from urllib.parse import urlparse
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

_LEGAL_SUFFIXES = frozenset(
    {
        "inc",
        "incorporated",
        "llc",
        "llp",
        "ltd",
        "limited",
        "corp",
        "corporation",
        "co",
        "company",
        "gmbh",
        "ag",
        "sa",
        "sarl",
        "sas",
        "plc",
        "bv",
        "nv",
        "ab",
        "as",
        "oy",
        "se",
        "pty",
        "pvt",
        "srl",
        "spa",
    }
)
_PUNCT_RE = re.compile(r"[^\w\s&+-]+", re.UNICODE)
_WHITESPACE_RE = re.compile(r"\s+")


def normalize_company_name(name: str) -> str:
    """Normalize a company name for deduplication and alias lookup."""
    cleaned = _PUNCT_RE.sub(" ", name.strip().lower())
    tokens = _WHITESPACE_RE.sub(" ", cleaned).strip().split()
    while len(tokens) > 1 and tokens[-1] in _LEGAL_SUFFIXES:
        tokens.pop()
    return " ".join(tokens)


def normalize_domain(raw: str | None) -> str | None:
    """Extract and normalize a bare website domain (e.g. 'stripe.com')."""
    if raw is None:
        return None
    stripped = raw.strip()
    if not stripped:
        return None
    if "://" not in stripped:
        stripped = f"https://{stripped}"
    parsed = urlparse(stripped)
    host = (parsed.hostname or "").lower().rstrip(".")
    if host.startswith("www."):
        host = host.removeprefix("www.")
    return host or None


class CompanyAlias(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID = Field(default_factory=uuid4)
    company_id: UUID
    alias: str = Field(min_length=1, max_length=200)
    alias_normalized: str = Field(min_length=1, max_length=200)


class Company(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True, extra="forbid")

    id: UUID = Field(default_factory=uuid4)
    name: str = Field(min_length=1, max_length=200)
    normalized_name: str = Field(min_length=1, max_length=200)
    website_domain: str | None = Field(default=None, max_length=255)
    careers_url: str | None = None
    logo_url: str | None = None
    notes: str | None = None
    aliases: list[CompanyAlias] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
