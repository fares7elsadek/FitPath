from functools import lru_cache
from pathlib import Path
import re
from typing import Any

import pycountry
from pydantic import BaseModel
import yaml

from app.modules.sources.domain.entities.posting_dto import RawLocation

_CITIES_YAML = Path(__file__).with_name("cities.yaml")


class ParsedLocation(BaseModel):
    raw: str
    city: str | None = None
    region: str | None = None
    country_code: str | None = None
    is_remote: bool = False
    remote_scope: str | None = None  # "GLOBAL" | region code ("EMEA","EU",...) | ISO-2 ("US","DE")
    location_key: str


# Region membership sets (ISO 3166-1 alpha-2)
EU_COUNTRIES: frozenset[str] = frozenset(
    {
        "AT",
        "BE",
        "BG",
        "HR",
        "CY",
        "CZ",
        "DK",
        "EE",
        "FI",
        "FR",
        "DE",
        "GR",
        "HU",
        "IE",
        "IT",
        "LV",
        "LT",
        "LU",
        "MT",
        "NL",
        "PL",
        "PT",
        "RO",
        "SK",
        "SI",
        "ES",
        "SE",
    }
)
EEA_COUNTRIES: frozenset[str] = EU_COUNTRIES | frozenset({"IS", "LI", "NO"})
EUROPE_COUNTRIES: frozenset[str] = EEA_COUNTRIES | frozenset(
    {"GB", "CH", "UA", "RS", "BA", "ME", "MK", "AL", "MD", "TR"}
)
DACH_COUNTRIES: frozenset[str] = frozenset({"DE", "AT", "CH"})
UK_COUNTRIES: frozenset[str] = frozenset({"GB"})
GCC_COUNTRIES: frozenset[str] = frozenset({"AE", "SA", "QA", "KW", "BH", "OM"})
MENA_COUNTRIES: frozenset[str] = GCC_COUNTRIES | frozenset(
    {"EG", "JO", "LB", "MA", "TN", "DZ", "IQ", "LY", "PS"}
)
EMEA_COUNTRIES: frozenset[str] = EUROPE_COUNTRIES | MENA_COUNTRIES | frozenset(
    {"ZA", "NG", "KE", "GH", "IL"}
)
NA_COUNTRIES: frozenset[str] = frozenset({"US", "CA"})
LATAM_COUNTRIES: frozenset[str] = frozenset(
    {"MX", "BR", "AR", "CO", "CL", "PE", "UY", "CR", "EC", "PA"}
)
APAC_COUNTRIES: frozenset[str] = frozenset(
    {"SG", "JP", "KR", "AU", "NZ", "IN", "HK", "TW", "ID", "MY", "PH", "TH", "VN"}
)

REGIONS: dict[str, frozenset[str]] = {
    "EU": EU_COUNTRIES,
    "EEA": EEA_COUNTRIES,
    "EUROPE": EUROPE_COUNTRIES,
    "DACH": DACH_COUNTRIES,
    "UK": UK_COUNTRIES,
    "GCC": GCC_COUNTRIES,
    "MENA": MENA_COUNTRIES,
    "EMEA": EMEA_COUNTRIES,
    "NA": NA_COUNTRIES,
    "LATAM": LATAM_COUNTRIES,
    "APAC": APAC_COUNTRIES,
}

REGION_LABELS: dict[str, str] = {
    "EU": "European Union (EU)",
    "EEA": "European Economic Area (EEA)",
    "EUROPE": "All Europe (incl. UK & CH)",
    "DACH": "DACH (Germany, Austria, Switzerland)",
    "UK": "United Kingdom",
    "GCC": "Gulf Cooperation Council (GCC)",
    "MENA": "Middle East & North Africa (MENA)",
    "EMEA": "EMEA",
    "NA": "North America (US & Canada)",
    "LATAM": "Latin America",
    "APAC": "Asia-Pacific",
}

_REGION_ALIASES: dict[str, str] = {
    "eu": "EU",
    "european union": "EU",
    "eea": "EEA",
    "europe": "EUROPE",
    "europa": "EUROPE",
    "dach": "DACH",
    "emea": "EMEA",
    "mena": "MENA",
    "middle east": "MENA",
    "gcc": "GCC",
    "gulf": "GCC",
    "north america": "NA",
    "americas": "NA",
    "amer": "NA",
    "latam": "LATAM",
    "latin america": "LATAM",
    "apac": "APAC",
    "asia pacific": "APAC",
    "asia-pacific": "APAC",
}

_COUNTRY_ALIASES: dict[str, str] = {
    "uk": "GB",
    "u.k.": "GB",
    "united kingdom": "GB",
    "great britain": "GB",
    "england": "GB",
    "scotland": "GB",
    "wales": "GB",
    "us": "US",
    "u.s.": "US",
    "u.s.a.": "US",
    "usa": "US",
    "united states": "US",
    "united states of america": "US",
    "deutschland": "DE",
    "germany": "DE",
    "österreich": "AT",
    "oesterreich": "AT",
    "austria": "AT",
    "schweiz": "CH",
    "suisse": "CH",
    "switzerland": "CH",
    "nederland": "NL",
    "holland": "NL",
    "netherlands": "NL",
    "the netherlands": "NL",
    "belgië": "BE",
    "belgique": "BE",
    "belgium": "BE",
    "españa": "ES",
    "espana": "ES",
    "spain": "ES",
    "italia": "IT",
    "italy": "IT",
    "france": "FR",
    "polska": "PL",
    "poland": "PL",
    "sverige": "SE",
    "sweden": "SE",
    "danmark": "DK",
    "denmark": "DK",
    "norge": "NO",
    "norway": "NO",
    "suomi": "FI",
    "finland": "FI",
    "czechia": "CZ",
    "czech republic": "CZ",
    "uae": "AE",
    "u.a.e.": "AE",
    "united arab emirates": "AE",
    "ksa": "SA",
    "saudi arabia": "SA",
    "egypt": "EG",
    "مصر": "EG",
    "south korea": "KR",
    "republic of korea": "KR",
    "korea": "KR",
    "turkiye": "TR",
    "türkiye": "TR",
    "turkey": "TR",
}

# US state abbreviations that often appear as "Austin, TX" or "San Francisco, CA"
_US_STATE_ABBREVS: frozenset[str] = frozenset(
    {
        "al",
        "ak",
        "az",
        "ar",
        "ca",
        "co",
        "ct",
        "de",
        "fl",
        "ga",
        "hi",
        "id",
        "il",
        "in",
        "ia",
        "ks",
        "ky",
        "la",
        "me",
        "md",
        "ma",
        "mi",
        "mn",
        "ms",
        "mo",
        "mt",
        "ne",
        "nv",
        "nh",
        "nj",
        "nm",
        "ny",
        "nc",
        "nd",
        "oh",
        "ok",
        "or",
        "pa",
        "ri",
        "sc",
        "sd",
        "tn",
        "tx",
        "ut",
        "vt",
        "va",
        "wa",
        "wv",
        "wi",
        "wy",
        "dc",
    }
)

_GLOBAL_REMOTE_WORDS = frozenset(
    {"global", "worldwide", "anywhere", "international", "any location", "distributed"}
)
_SPLIT_RE = re.compile(r"\s*(?:;|\||·|\bor\b)\s*", re.IGNORECASE)
_REMOTE_RE = re.compile(r"\b(?:remote|work\s+from\s+home|wfh|distributed)\b", re.IGNORECASE)
_MODE_NOISE_RE = re.compile(
    r"\b(?:remote|hybrid|on[-\s]?site|onsite|in[-\s]?office|only|based|friendly|first|flexible|full[-\s]?time)\b",
    re.IGNORECASE,
)


@lru_cache(maxsize=1)
def load_cities() -> dict[str, tuple[str, str]]:
    """Load city alias -> (canonical_city, country_code) from cities.yaml."""
    raw_data: dict[str, Any] = yaml.safe_load(_CITIES_YAML.read_text(encoding="utf-8")) or {}
    mapping: dict[str, tuple[str, str]] = {}
    for city_key, meta in (raw_data.get("cities") or {}).items():
        mapping[str(city_key).strip().lower()] = (
            str(meta["canonical"]).strip().lower(),
            str(meta["country"]).strip().upper(),
        )
    return mapping


def country_in_region(country_code: str, region: str) -> bool:
    code = country_code.strip().upper()
    reg = region.strip().upper()
    if code == reg:
        return True
    members = REGIONS.get(reg)
    return code in members if members is not None else False


def resolve_country_code(token: str) -> str | None:
    """Resolve a country name or ISO-2 code to an ISO 3166-1 alpha-2 code."""
    cleaned = token.strip().lower().strip("()[].,")
    if not cleaned:
        return None
    if cleaned in _COUNTRY_ALIASES:
        return _COUNTRY_ALIASES[cleaned]

    if len(cleaned) == 2 and cleaned.isalpha():
        country = pycountry.countries.get(alpha_2=cleaned.upper())
        if country is not None:
            return str(country.alpha_2)
        return None

    if len(cleaned) >= 4:
        country = pycountry.countries.get(name=cleaned.title())
        if country is not None:
            return str(country.alpha_2)
        for item in pycountry.countries:
            common = getattr(item, "common_name", None)
            if common and common.lower() == cleaned:
                return str(item.alpha_2)
            if item.name.lower() == cleaned:
                return str(item.alpha_2)
    return None


def resolve_region_code(token: str) -> str | None:
    cleaned = token.strip().lower().strip("()[].,")
    return _REGION_ALIASES.get(cleaned)


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")
    return slug or "unknown"


def _parse_single_segment(segment: str, *, inherited_remote: bool = False) -> ParsedLocation:
    cities = load_cities()
    raw = segment.strip()
    is_remote = inherited_remote or bool(_REMOTE_RE.search(raw))

    # Strip parentheses into comma-separated tokens so "Hybrid (Amsterdam, NL)" parses cleanly
    normalized = raw.replace("(", ", ").replace(")", ", ").replace(" - ", ", ").replace(" – ", ", ")
    normalized = normalized.replace("/", ", ")

    tokens = [t.strip() for t in normalized.split(",") if t.strip()]

    city: str | None = None
    country_code: str | None = None
    region: str | None = None
    explicit_global = False

    # Check tokens in order; track US state hint only when paired with another token
    cleaned_tokens: list[str] = []
    for tok in tokens:
        stripped = _MODE_NOISE_RE.sub(" ", tok)
        stripped = re.sub(r"\s+", " ", stripped).strip(" -–—.,")
        if stripped:
            cleaned_tokens.append(stripped)

    has_us_state_hint = False
    for idx, tok in enumerate(cleaned_tokens):
        low = tok.lower()
        if low in _GLOBAL_REMOTE_WORDS:
            explicit_global = True
            continue

        # Check city first (e.g., "Berlin", "Munich", "New York", "Cairo")
        if city is None and low in cities:
            city, inferred_country = cities[low]
            if country_code is None:
                country_code = inferred_country
            continue

        # Check region (EMEA, EU, Europe, DACH, MENA, etc.)
        reg = resolve_region_code(tok)
        if reg is not None:
            region = reg
            continue

        # Disambiguate 2-letter US state abbreviations like "CA" or "DE" when preceded by a city
        if (
            len(low) == 2
            and low in _US_STATE_ABBREVS
            and idx > 0
            and (country_code == "US" or (city is not None and country_code == "US"))
        ):
            has_us_state_hint = True
            continue

        # If a known city already resolved to a US city, don't let "DE" (Delaware) or "CA" (California)
        # overwrite country_code=US with Germany/Canada
        if city is not None and country_code == "US" and low in _US_STATE_ABBREVS:
            has_us_state_hint = True
            continue

        # Check country name / code
        cc = resolve_country_code(tok)
        if cc is not None:
            # Guard against "Austin, CA" or "Portland, OR" where 2-letter token is a US state
            # when no country was resolved yet and an earlier token wasn't a non-US city
            if (
                len(low) == 2
                and low in _US_STATE_ABBREVS
                and idx > 0
                and city is None
                and low in {"ca", "co", "ga", "id", "il", "in", "la", "ma", "md", "me", "mn", "mo", "mt", "nc", "ne", "pa", "sc", "sd", "va"}
            ):
                # Prefer country only if not followed by US; check if later token says US
                later_us = any(
                    resolve_country_code(later) == "US" for later in cleaned_tokens[idx + 1 :]
                )
                if later_us:
                    has_us_state_hint = True
                    continue
            country_code = cc
            continue

        # US state abbreviation (not a country code, e.g. TX, NY, WA, FL)
        if len(low) == 2 and low in _US_STATE_ABBREVS and idx > 0:
            has_us_state_hint = True

    if country_code is None and has_us_state_hint:
        country_code = "US"

    # Determine remote_scope and location_key
    remote_scope: str | None = None
    if is_remote:
        if explicit_global or (country_code is None and region is None and city is None):
            remote_scope = "GLOBAL"
            location_key = "remote:GLOBAL"
        elif country_code is not None:
            remote_scope = country_code
            location_key = f"remote:{country_code}"
        elif region is not None:
            remote_scope = region
            location_key = f"remote:{region}"
        else:
            remote_scope = "GLOBAL"
            location_key = "remote:GLOBAL"
    elif city is not None and country_code is not None:
        location_key = f"city:{city}|{country_code}"
    elif country_code is not None:
        location_key = f"country:{country_code}"
    elif region is not None:
        location_key = f"region:{region}"
    else:
        location_key = f"raw:{_slugify(raw)}"

    return ParsedLocation(
        raw=raw,
        city=city,
        region=region,
        country_code=country_code,
        is_remote=is_remote,
        remote_scope=remote_scope,
        location_key=location_key,
    )


def parse_locations(raw_locations: list[RawLocation]) -> list[ParsedLocation]:
    """Parse provider location strings into structured, normalized locations."""
    parsed: list[ParsedLocation] = []
    seen_keys: set[str] = set()

    for loc in raw_locations:
        raw_str = loc.raw.strip()
        if not raw_str:
            continue

        segments = [seg.strip() for seg in _SPLIT_RE.split(raw_str) if seg.strip()]
        if not segments:
            segments = [raw_str]

        for segment in segments:
            item = _parse_single_segment(segment, inherited_remote=loc.is_remote)
            if item.location_key not in seen_keys:
                seen_keys.add(item.location_key)
                parsed.append(item)

    return parsed


def extract_location_keys(parsed: list[ParsedLocation]) -> list[str]:
    return sorted({loc.location_key for loc in parsed if loc.location_key})


def extract_country_codes(parsed: list[ParsedLocation]) -> list[str]:
    return sorted({loc.country_code for loc in parsed if loc.country_code})
