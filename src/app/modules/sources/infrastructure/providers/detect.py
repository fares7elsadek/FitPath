from dataclasses import dataclass
import re
from typing import Any
from urllib.parse import parse_qs, urlencode, urljoin, urlparse

from ats_scrapers.resolve import resolve_careers_url
from selectolax.lexbor import LexborHTMLParser

from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.modules.sources.domain.providers.registry import (
    ProviderRegistry,
    default_provider_registry,
)
from app.modules.sources.infrastructure.providers.ats_scrapers.catalog import (
    ATS_SCRAPER_SPECS,
    NATIVE_PROVIDER_KINDS,
    AtsScraperSpec,
    get_spec_for_ats_type,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

_GH_HOST_RE = re.compile(r"^(?:job-)?boards(?:\.[a-z]{2,4})?\.greenhouse\.io$")
_LEVER_US_HOSTS = frozenset({"jobs.lever.co", "jobs.us.lever.co"})
_LEVER_EU_HOSTS = frozenset({"jobs.eu.lever.co"})
_ASHBY_HOST_RE = re.compile(r"^jobs(?:\.[a-z]{2,4})?\.ashbyhq\.com$")
_WORKABLE_SUBDOMAIN_RE = re.compile(r"^([a-z0-9-]+)\.workable\.com$")
_RECRUITEE_HOST_RE = re.compile(r"^([a-z0-9-]+)\.recruitee\.com$")
_TEAMTAILOR_HOST_RE = re.compile(r"^([a-z0-9-]+)\.teamtailor\.com$")
_SMARTRECRUITERS_HOSTS = frozenset({"careers.smartrecruiters.com", "jobs.smartrecruiters.com"})
_PERSONIO_HOST_RE = re.compile(r"^([a-z0-9-]+)\.jobs\.personio\.(de|com)$")
_PERSONIO_LANG_RE = re.compile(r"^[a-zA-Z]{2}(?:-[a-zA-Z]{2})?$")

# Additional URL matchers for ats-scrapers providers not covered by resolve_careers_url
_ADP_HOSTS = frozenset({"workforcenow.adp.com", "workforcenow.cloud.adp.com"})
_CSOD_HOST_RE = re.compile(r"^([a-z0-9-]+)\.csod\.com$")
_CSOD_SITE_RE = re.compile(r"/ux/ats/careersite/(\d+)(?:/|$)", re.IGNORECASE)
_CSOD_IGNORED_SUBS = frozenset({"www", "na", "eu", "uk", "ap", "api", "help", "support", "login"})
_SF_LEGACY_HOST_RE = re.compile(r"^career\d*\.successfactors\.(?:com|eu)$")
_SF_JOBS2WEB_HOST_RE = re.compile(r"^([a-z0-9-]+)\.jobs2web\.com$")
_RECRUITERBOX_HOST_RE = re.compile(r"^([a-z0-9-]+)\.(?:hire\.trakstar\.com|recruiterbox\.com)$")
_ORACLE_HOST_RE = re.compile(r"^[a-z0-9-]+\.(?:fa\.[a-z0-9-]+\.)?oraclecloud\.com$")
_WTTJ_COMPANY_PATH_RE = re.compile(r"^/(?:[a-z]{2}/)?companies/([a-z0-9][a-z0-9_-]*)(?:/|$)", re.IGNORECASE)

# Direct host matchers for single-company career sites and single-source boards
_DIRECT_HOST_PROVIDERS: dict[str, tuple[ProviderKind, str, str]] = {
    # Company career sites
    "amazon.jobs": (ProviderKind.AMAZON, "amazon", "Amazon"),
    "jobs.apple.com": (ProviderKind.APPLE, "apple", "Apple"),
    "careers.bendingspoons.com": (ProviderKind.BENDING_SPOONS, "bending_spoons", "Bending Spoons"),
    "jobs.bendingspoons.com": (ProviderKind.BENDING_SPOONS, "bending_spoons", "Bending Spoons"),
    "jobs.bytedance.com": (ProviderKind.BYTEDANCE, "bytedance", "ByteDance"),
    "careers.google.com": (ProviderKind.GOOGLE, "google", "Google"),
    "zhaopin.jd.com": (ProviderKind.JD, "jd", "JD.com"),
    "campus.jd.com": (ProviderKind.JD, "jd", "JD.com"),
    "rabota.magnit.ru": (ProviderKind.MAGNIT, "magnit", "Magnit"),
    "metacareers.com": (ProviderKind.META, "meta", "Meta"),
    "talent.pingan.com": (ProviderKind.PINGAN, "pingan", "Ping An"),
    "campus.pingan.com": (ProviderKind.PINGAN, "pingan", "Ping An"),
    "careers.tiktok.com": (ProviderKind.TIKTOK, "tiktok", "TikTok"),
    "lifeattiktok.com": (ProviderKind.TIKTOK, "tiktok", "TikTok"),
    # Multi-employer ATS bulk feeds
    "apply.refline.ch": (ProviderKind.REFLINE, "refline", "Refline"),
    "jobs.workable.com": (ProviderKind.WORKABLE_MARKETPLACE, "any", "Workable Marketplace"),
    # Government & public-sector boards
    "arbetsformedlingen.se": (ProviderKind.ARBETSFORMEDLINGEN, "arbetsformedlingen", "Arbetsförmedlingen"),
    "arbeitsagentur.de": (ProviderKind.BUNDESAGENTUR, "bundesagentur", "Bundesagentur für Arbeit"),
    "eures.europa.eu": (ProviderKind.EURES, "eures", "EURES"),
    "jobbank.gc.ca": (ProviderKind.JOBBANKCA, "jobbankca", "Job Bank Canada"),
    "mycareersfuture.gov.sg": (ProviderKind.MYCAREERSFUTURE, "mycareersfuture", "MyCareersFuture"),
    "taiwanjobs.gov.tw": (ProviderKind.TAIWANJOBS, "taiwanjobs", "TaiwanJobs"),
    "teaching-vacancies.service.gov.uk": (ProviderKind.TEACHING_VACANCIES, "teaching_vacancies", "Teaching Vacancies"),
    "usajobs.gov": (ProviderKind.USAJOBS, "usajobs", "USAJOBS"),
    # Commercial & niche job boards
    "brightermonday.co.ke": (ProviderKind.BRIGHTERMONDAY, "ke", "BrighterMonday Kenya"),
    "brightermonday.co.ug": (ProviderKind.BRIGHTERMONDAY, "ug", "BrighterMonday Uganda"),
    "builtin.com": (ProviderKind.BUILTIN, "builtin", "Built In"),
    "emploitic.com": (ProviderKind.EMPLOITIC, "emploitic", "Emploitic"),
    "getonbrd.com": (ProviderKind.GETONBRD, "getonbrd", "Get on Board"),
    "infojobs.net": (ProviderKind.INFOJOBS_ES, "infojobs_es", "InfoJobs Spain"),
    "jobberman.com": (ProviderKind.JOBBERMAN, "ng", "Jobberman Nigeria"),
    "jobberman.com.gh": (ProviderKind.JOBBERMAN, "gh", "Jobberman Ghana"),
    "jobs.cz": (ProviderKind.JOBS_CZ, "jobs_cz", "jobs.cz"),
    "jobs.ch": (ProviderKind.JOBSCH, "jobsch", "jobs.ch"),
    "getmanfred.com": (ProviderKind.MANFRED, "manfred", "Manfred"),
    "work.mercor.com": (ProviderKind.MERCOR, "mercor", "Mercor"),
    "programathor.com.br": (ProviderKind.PROGRAMATHOR, "programathor", "Programathor"),
    "remoteok.com": (ProviderKind.REMOTEOK, "remoteok", "Remote OK"),
    "au.seek.com": (ProviderKind.SEEK, "au", "SEEK Australia"),
    "seek.com.au": (ProviderKind.SEEK, "au", "SEEK Australia"),
    "seek.co.nz": (ProviderKind.SEEK, "nz", "SEEK New Zealand"),
    "hk.jobsdb.com": (ProviderKind.SEEK, "hk", "JobsDB Hong Kong"),
    "th.jobsdb.com": (ProviderKind.SEEK, "th", "JobsDB Thailand"),
    "my.jobstreet.com": (ProviderKind.SEEK, "my", "JobStreet Malaysia"),
    "id.jobstreet.com": (ProviderKind.SEEK, "id", "JobStreet Indonesia"),
    "ph.jobstreet.com": (ProviderKind.SEEK, "ph", "JobStreet Philippines"),
    "sg.jobstreet.com": (ProviderKind.SEEK, "sg", "JobStreet Singapore"),
    "thehub.io": (ProviderKind.THEHUB, "thehub", "The Hub"),
    "wanted.co.kr": (ProviderKind.WANTED, "wanted", "Wanted"),
    "wellfound.com": (ProviderKind.WELLFOUND, "wellfound", "Wellfound"),
    "weworkremotely.com": (ProviderKind.WEWORKREMOTELY, "weworkremotely", "We Work Remotely"),
    "workatastartup.com": (ProviderKind.YCOMBINATOR, "ycombinator", "Y Combinator"),
}

_EMBED_GH_RE = re.compile(
    r"(?:job-)?boards(?:\.[a-z]{2,4})?\.greenhouse\.io/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_GH_FOR_RE = re.compile(
    r"greenhouse\.io/embed/job_board(?:[/.]js)?\?[^\"'\s]*\bfor=([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_LEVER_RE = re.compile(
    r"jobs\.(?:(eu|us)\.)?lever\.co/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_ASHBY_RE = re.compile(
    r"jobs(?:\.[a-z]{2,4})?\.ashbyhq\.com/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_WORKABLE_RE = re.compile(
    r"apply\.workable\.com/(?:api/v1/widget/accounts/)?([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_RECRUITEE_RE = re.compile(
    r"https?://([a-zA-Z0-9-]+)\.recruitee\.com(?:/|\"|'|\s|$)",
    re.IGNORECASE,
)
_EMBED_TEAMTAILOR_RE = re.compile(
    r"https?://([a-zA-Z0-9-]+)\.teamtailor\.com(?:/|\"|'|\s|$)",
    re.IGNORECASE,
)
_EMBED_SMARTRECRUITERS_RE = re.compile(
    r"(?:careers|jobs)\.smartrecruiters\.com/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_PERSONIO_RE = re.compile(
    r"https?://([a-zA-Z0-9-]+)\.jobs\.personio\.(de|com)(?:/|\"|'|\s|$)",
    re.IGNORECASE,
)

_IGNORED_SEGMENTS = frozenset(
    {"embed", "v1", "api", "jobs", "postings", "static", "assets", "oneclick-ui"}
)
_IGNORED_SUBDOMAINS = frozenset(
    {"www", "apply", "app", "api", "help", "docs", "support", "blog", "resources", "careers"}
)


@dataclass(frozen=True, slots=True)
class DetectedSource:
    provider_kind: ProviderKind
    provider_key: str
    config: dict[str, Any]
    suggested_name: str
    confidence: str  # "direct_url" | "html_embed"


def _humanize_slug(slug: str) -> str:
    return " ".join(part.capitalize() for part in re.split(r"[-_.]+", slug) if part) or slug


def _suggest_name_for_ats_target(spec: AtsScraperSpec, target: str) -> str:
    """Derive a readable suggested company name from an ats-scrapers slug or board URL."""
    if spec.input_mode == "none":
        return (
            spec.display_name.removesuffix(" Careers").removesuffix(" Jobs").strip()
            or spec.display_name
        )

    cleaned = target.strip()
    if cleaned.startswith(("http://", "https://")):
        parsed = urlparse(cleaned)
        host = (parsed.hostname or "").lower()
        qs = parse_qs(parsed.query)
        segments = [seg for seg in parsed.path.split("/") if seg]

        if spec.kind == ProviderKind.TALEO and qs.get("org"):
            return _humanize_slug(qs["org"][0])
        if spec.kind == ProviderKind.SUCCESSFACTORS and qs.get("company"):
            return _humanize_slug(qs["company"][0])
        if spec.kind == ProviderKind.ADP:
            return "ADP Careers"
        if spec.kind == ProviderKind.UKG and segments:
            return _humanize_slug(segments[0])
        if spec.kind == ProviderKind.APPLITRACK and segments:
            return _humanize_slug(segments[0])
        if host:
            first_label = host.split(".")[0]
            if first_label == "www" and len(host.split(".")) > 2:
                first_label = host.split(".")[1]
            if first_label.startswith("careers-"):
                first_label = first_label.removeprefix("careers-")
            elif first_label.startswith("uscareers-"):
                first_label = first_label.removeprefix("uscareers-")
            return _humanize_slug(first_label)
        return spec.display_name

    if spec.kind in {ProviderKind.TALEO_ENTERPRISE, ProviderKind.DVINCI}:
        zone = cleaned.split("/", 1)[0].split(".", 1)[0]
        return _humanize_slug(zone)
    if spec.kind in {
        ProviderKind.DAYFORCE,
        ProviderKind.PAGEUP,
        ProviderKind.COMEET,
        ProviderKind.CATSONE,
    }:
        return _humanize_slug(cleaned.split("/", 1)[0])
    if spec.kind == ProviderKind.MOKA:
        parts = cleaned.split("/")
        tenant = parts[1] if parts and parts[0] == "hire-r1" and len(parts) > 1 else parts[0]
        return _humanize_slug(tenant)
    if spec.kind == ProviderKind.JOBVITE and cleaned.startswith("careers/"):
        return _humanize_slug(cleaned.removeprefix("careers/"))
    return _humanize_slug(cleaned.split("/")[-1])


def _build_ats_detected_source(
    spec: AtsScraperSpec,
    target: str,
    *,
    options: dict[str, Any] | None = None,
    suggested_name: str | None = None,
    confidence: str = "direct_url",
    registry: ProviderRegistry | None = None,
) -> DetectedSource | None:
    target_registry = registry or default_provider_registry
    if spec.kind not in set(target_registry.supported_kinds()):
        return None
    provider = target_registry.get(spec.kind)
    cfg: dict[str, Any] = {"target": target}
    if options:
        cfg["options"] = dict(options)
    validated = provider.config_model.model_validate(cfg)
    provider_key = provider.build_provider_key(validated)
    return DetectedSource(
        provider_kind=spec.kind,
        provider_key=provider_key,
        config=validated.model_dump(),
        suggested_name=suggested_name or _suggest_name_for_ats_target(spec, target),
        confidence=confidence,
    )


def _detect_custom_ats_url(
    url: str,
    *,
    registry: ProviderRegistry | None = None,
) -> DetectedSource | None:
    """Detect ats-scrapers URLs not covered by ats_scrapers.resolve_careers_url."""
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    if not host:
        return None
    bare_host = host.removeprefix("www.")
    path_lower = parsed.path.lower()

    # Direct single-company career sites & job/gov boards by host
    if bare_host in _DIRECT_HOST_PROVIDERS:
        kind, default_target, name = _DIRECT_HOST_PROVIDERS[bare_host]
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[kind],
            default_target,
            suggested_name=name,
            registry=registry,
        )

    # Path-scoped company career sites on main corporate domains
    if bare_host == "google.com" and "/about/careers" in path_lower:
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.GOOGLE],
            "google",
            suggested_name="Google",
            registry=registry,
        )
    if bare_host == "uber.com" and "/careers" in path_lower:
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.UBER],
            "uber",
            suggested_name="Uber",
            registry=registry,
        )
    if bare_host == "shopify.com" and "/careers" in path_lower:
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.SHOPIFY],
            "shopify",
            suggested_name="Shopify",
            registry=registry,
        )
    if bare_host == "tesla.com" and "/careers" in path_lower:
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.TESLA],
            "tesla",
            suggested_name="Tesla",
            registry=registry,
        )

    # Welcome to the Jungle: all jobs or company-scoped page
    if bare_host == "welcometothejungle.com":
        comp_match = _WTTJ_COMPANY_PATH_RE.match(parsed.path)
        target = comp_match.group(1) if comp_match else "*"
        name = _humanize_slug(target) if comp_match else "Welcome to the Jungle"
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.WELCOMETOTHEJUNGLE],
            target,
            suggested_name=name,
            registry=registry,
        )

    # Oracle HCM Cloud: {tenant}.fa.{region}.oraclecloud.com/hcmUI/CandidateExperience/...
    if _ORACLE_HOST_RE.match(host) and "/hcmui/candidateexperience" in path_lower:
        query = f"?{parsed.query}" if parsed.query else ""
        canonical = f"https://{host}{parsed.path.rstrip('/')}{query}"
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.ORACLE],
            canonical,
            registry=registry,
        )

    # ADP Workforce Now: workforcenow[.cloud].adp.com/.../recruitment.html?cid=...&ccId=...
    if host in _ADP_HOSTS:
        qs = parse_qs(parsed.query)
        cid = (qs.get("cid") or [""])[0].strip()
        cc_id = (qs.get("ccId") or qs.get("ccid") or [""])[0].strip()
        if cid and cc_id:
            params: dict[str, str] = {"cid": cid, "ccId": cc_id}
            lang = (qs.get("lang") or [""])[0].strip()
            if lang:
                params["lang"] = lang
            canonical = (
                f"https://{host}/mascsr/default/mdf/recruitment/recruitment.html?"
                f"{urlencode(params)}"
            )
            return _build_ats_detected_source(
                ATS_SCRAPER_SPECS[ProviderKind.ADP],
                canonical,
                registry=registry,
            )

    # Cornerstone OnDemand: {slug}.csod.com/ux/ats/careersite/{site_id}/...
    if (match := _CSOD_HOST_RE.match(host)) and match.group(1) not in _CSOD_IGNORED_SUBS:
        slug = match.group(1)
        site_match = _CSOD_SITE_RE.search(parsed.path)
        options: dict[str, Any] = {}
        if site_match:
            site_id = int(site_match.group(1))
            if site_id != 1:
                options["site_id"] = site_id
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.CORNERSTONE],
            slug,
            options=options or None,
            registry=registry,
        )

    # SAP SuccessFactors (legacy /career?company=ID and *.jobs2web.com)
    if _SF_LEGACY_HOST_RE.match(host):
        qs = parse_qs(parsed.query)
        company = (qs.get("company") or [""])[0].strip()
        if company:
            canonical = f"https://{host}/career?{urlencode({'company': company})}"
            return _build_ats_detected_source(
                ATS_SCRAPER_SPECS[ProviderKind.SUCCESSFACTORS],
                canonical,
                registry=registry,
            )
    if (match := _SF_JOBS2WEB_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.SUCCESSFACTORS],
            f"https://{host}",
            registry=registry,
        )

    # Recruiterbox / Trakstar Hire: {slug}.hire.trakstar.com or {slug}.recruiterbox.com
    if (match := _RECRUITERBOX_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        return _build_ats_detected_source(
            ATS_SCRAPER_SPECS[ProviderKind.RECRUITERBOX],
            match.group(1).lower(),
            registry=registry,
        )

    return None


def _detect_ats_scrapers_from_url_only(
    url: str,
    *,
    registry: ProviderRegistry | None = None,
) -> DetectedSource | None:
    """Resolve non-native ATS board URLs via custom rules + ats_scrapers.resolve_careers_url."""
    custom = _detect_custom_ats_url(url, registry=registry)
    if custom is not None:
        return custom

    try:
        resolved = resolve_careers_url(url.strip())
    except Exception:
        return None
    if resolved is None:
        return None

    spec = get_spec_for_ats_type(resolved.ats.value)
    if spec is None or spec.kind in NATIVE_PROVIDER_KINDS:
        return None

    options: dict[str, Any] = {}
    if spec.kind == ProviderKind.EIGHTFOLD:
        qs = parse_qs(urlparse(url.strip()).query)
        domain_vals = qs.get("domain")
        if domain_vals and domain_vals[0].strip():
            options["domain"] = domain_vals[0].strip()

    try:
        return _build_ats_detected_source(
            spec,
            resolved.slug,
            options=options or None,
            registry=registry,
        )
    except Exception:
        return None


def detect_from_url_only(
    url: str,
    *,
    registry: ProviderRegistry | None = None,
) -> DetectedSource | None:
    """Detect a supported ATS directly from its canonical job board URL (no HTTP calls).

    Native FitPath providers are checked first to preserve existing config schemas
    and behavior, followed by enabled ats-scrapers providers.
    """
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    segments = [seg for seg in parsed.path.split("/") if seg]

    if _GH_HOST_RE.match(host):
        if segments and segments[0].lower() == "embed":
            qs = parse_qs(parsed.query)
            qs_for = qs.get("for")
            token = qs_for[0] if qs_for else None
            if token:
                return DetectedSource(
                    provider_kind=ProviderKind.GREENHOUSE,
                    provider_key=token.lower(),
                    config={"board_token": token},
                    suggested_name=_humanize_slug(token),
                    confidence="direct_url",
                )
        elif segments and segments[0].lower() not in _IGNORED_SEGMENTS:
            token = segments[0]
            return DetectedSource(
                provider_kind=ProviderKind.GREENHOUSE,
                provider_key=token.lower(),
                config={"board_token": token},
                suggested_name=_humanize_slug(token),
                confidence="direct_url",
            )

    if (
        host == "boards-api.greenhouse.io"
        and len(segments) >= 3
        and segments[0].lower() == "v1"
        and segments[1].lower() == "boards"
        and segments[2].lower() not in _IGNORED_SEGMENTS
    ):
        token = segments[2]
        return DetectedSource(
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key=token.lower(),
            config={"board_token": token},
            suggested_name=_humanize_slug(token),
            confidence="direct_url",
        )

    if host in _LEVER_US_HOSTS and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        site = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.LEVER,
            provider_key=site.lower(),
            config={"site": site, "region": "us"},
            suggested_name=_humanize_slug(site),
            confidence="direct_url",
        )

    if host in _LEVER_EU_HOSTS and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        site = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.LEVER,
            provider_key=f"eu:{site.lower()}",
            config={"site": site, "region": "eu"},
            suggested_name=_humanize_slug(site),
            confidence="direct_url",
        )

    if _ASHBY_HOST_RE.match(host) and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        board = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.ASHBY,
            provider_key=board.lower(),
            config={"board_name": board},
            suggested_name=_humanize_slug(board),
            confidence="direct_url",
        )

    if host == "apply.workable.com" and segments:
        if (
            len(segments) >= 5
            and segments[0].lower() == "api"
            and segments[1].lower() == "v1"
            and segments[2].lower() == "widget"
            and segments[3].lower() == "accounts"
        ):
            slug = segments[4]
            return DetectedSource(
                provider_kind=ProviderKind.WORKABLE,
                provider_key=slug.lower(),
                config={"account_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="direct_url",
            )
        if segments[0].lower() not in _IGNORED_SEGMENTS:
            slug = segments[0]
            return DetectedSource(
                provider_kind=ProviderKind.WORKABLE,
                provider_key=slug.lower(),
                config={"account_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="direct_url",
            )

    if (match := _WORKABLE_SUBDOMAIN_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        slug = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.WORKABLE,
            provider_key=slug.lower(),
            config={"account_slug": slug},
            suggested_name=_humanize_slug(slug),
            confidence="direct_url",
        )

    if (match := _RECRUITEE_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        sub = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.RECRUITEE,
            provider_key=sub.lower(),
            config={"subdomain": sub},
            suggested_name=_humanize_slug(sub),
            confidence="direct_url",
        )

    if (match := _TEAMTAILOR_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        slug = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.TEAMTAILOR,
            provider_key=slug.lower(),
            config={"company_slug": slug},
            suggested_name=_humanize_slug(slug),
            confidence="direct_url",
        )

    if host in _SMARTRECRUITERS_HOSTS and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        company_id = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.SMARTRECRUITERS,
            provider_key=company_id.lower(),
            config={"company_identifier": company_id},
            suggested_name=_humanize_slug(company_id),
            confidence="direct_url",
        )

    if (
        host == "api.smartrecruiters.com"
        and len(segments) >= 3
        and segments[0].lower() == "v1"
        and segments[1].lower() == "companies"
        and segments[2].lower() not in _IGNORED_SEGMENTS
    ):
        company_id = segments[2]
        return DetectedSource(
            provider_kind=ProviderKind.SMARTRECRUITERS,
            provider_key=company_id.lower(),
            config={"company_identifier": company_id},
            suggested_name=_humanize_slug(company_id),
            confidence="direct_url",
        )

    if (match := _PERSONIO_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        slug = match.group(1)
        domain = match.group(2).lower()
        qs = parse_qs(parsed.query)
        lang_vals = qs.get("language")
        lang = (
            lang_vals[0].strip()
            if lang_vals and _PERSONIO_LANG_RE.match(lang_vals[0].strip())
            else None
        )
        cfg: dict[str, Any] = {"company_slug": slug, "domain": domain}
        key_parts: list[str] = []
        if domain != "de":
            key_parts.append(domain)
        key_parts.append(slug.lower())
        if lang:
            cfg["language"] = lang
            key_parts.append(lang.lower())
        return DetectedSource(
            provider_kind=ProviderKind.PERSONIO,
            provider_key=":".join(key_parts),
            config=cfg,
            suggested_name=_humanize_slug(slug),
            confidence="direct_url",
        )

    return _detect_ats_scrapers_from_url_only(url, registry=registry)


def detect_from_html(
    html_content: str,
    *,
    base_url: str | None = None,
    registry: ProviderRegistry | None = None,
) -> DetectedSource | None:
    """Inspect a career page's HTML for embedded supported ATS boards."""
    tree = LexborHTMLParser(html_content)
    candidates: list[str] = []
    for node in tree.css("script[src], iframe[src], a[href], link[href]"):
        val = node.attributes.get("src") or node.attributes.get("href")
        if val:
            candidates.append(val)

    blob = "\n".join(candidates)

    if match := _EMBED_GH_FOR_RE.search(blob):
        token = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key=token.lower(),
            config={"board_token": token},
            suggested_name=_humanize_slug(token),
            confidence="html_embed",
        )

    for match in _EMBED_GH_RE.finditer(blob):
        token = match.group(1)
        if token and token.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.GREENHOUSE,
                provider_key=token.lower(),
                config={"board_token": token},
                suggested_name=_humanize_slug(token),
                confidence="html_embed",
            )

    for match in _EMBED_LEVER_RE.finditer(blob):
        is_eu = (match.group(1) or "").lower() == "eu"
        site = match.group(2)
        if site.lower() not in _IGNORED_SEGMENTS:
            region = "eu" if is_eu else "us"
            return DetectedSource(
                provider_kind=ProviderKind.LEVER,
                provider_key=f"eu:{site.lower()}" if is_eu else site.lower(),
                config={"site": site, "region": region},
                suggested_name=_humanize_slug(site),
                confidence="html_embed",
            )

    for match in _EMBED_ASHBY_RE.finditer(blob):
        board = match.group(1)
        if board.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.ASHBY,
                provider_key=board.lower(),
                config={"board_name": board},
                suggested_name=_humanize_slug(board),
                confidence="html_embed",
            )

    for match in _EMBED_WORKABLE_RE.finditer(blob):
        slug = match.group(1)
        if slug.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.WORKABLE,
                provider_key=slug.lower(),
                config={"account_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="html_embed",
            )

    for match in _EMBED_RECRUITEE_RE.finditer(blob):
        sub = match.group(1)
        if sub.lower() not in _IGNORED_SUBDOMAINS:
            return DetectedSource(
                provider_kind=ProviderKind.RECRUITEE,
                provider_key=sub.lower(),
                config={"subdomain": sub},
                suggested_name=_humanize_slug(sub),
                confidence="html_embed",
            )

    for match in _EMBED_TEAMTAILOR_RE.finditer(blob):
        slug = match.group(1)
        if slug.lower() not in _IGNORED_SUBDOMAINS:
            return DetectedSource(
                provider_kind=ProviderKind.TEAMTAILOR,
                provider_key=slug.lower(),
                config={"company_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="html_embed",
            )

    for match in _EMBED_SMARTRECRUITERS_RE.finditer(blob):
        company_id = match.group(1)
        if company_id.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.SMARTRECRUITERS,
                provider_key=company_id.lower(),
                config={"company_identifier": company_id},
                suggested_name=_humanize_slug(company_id),
                confidence="html_embed",
            )

    for match in _EMBED_PERSONIO_RE.finditer(blob):
        slug = match.group(1)
        domain = match.group(2).lower()
        if slug.lower() not in _IGNORED_SUBDOMAINS:
            key = f"{domain}:{slug.lower()}" if domain != "de" else slug.lower()
            return DetectedSource(
                provider_kind=ProviderKind.PERSONIO,
                provider_key=key,
                config={"company_slug": slug, "domain": domain},
                suggested_name=_humanize_slug(slug),
                confidence="html_embed",
            )

    # Check extracted embedded links/iframes/scripts against enabled ats-scrapers URL matchers
    for raw_candidate in candidates:
        candidate = raw_candidate.strip()
        if not candidate or candidate.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        if base_url and not candidate.startswith(("http://", "https://", "//")):
            candidate = urljoin(base_url, candidate)
        elif candidate.startswith("//"):
            candidate = f"https:{candidate}"
        if not candidate.startswith(("http://", "https://")):
            continue
        detected = _detect_ats_scrapers_from_url_only(candidate, registry=registry)
        if detected is not None:
            return DetectedSource(
                provider_kind=detected.provider_kind,
                provider_key=detected.provider_key,
                config=detected.config,
                suggested_name=detected.suggested_name,
                confidence="html_embed",
            )

    return None


async def detect_source_from_url(
    url: str,
    http_client: OutboundHttpClient,
    *,
    resolve_host: bool = True,
    registry: ProviderRegistry | None = None,
) -> DetectedSource | None:
    """Detect ATS directly from URL patterns or by fetching the career page safely."""
    direct = detect_from_url_only(url, registry=registry)
    if direct is not None:
        return direct

    response = await http_client.get(
        url,
        validate_ssrf=True,
        resolve_host=resolve_host,
        follow_redirects=True,
    )
    if response.status_code != 200:
        return None

    # Check final redirected URL first (e.g. acme.com/careers -> boards.greenhouse.io/acme)
    final_url = str(response.url)
    final_direct = detect_from_url_only(final_url, registry=registry)
    if final_direct is not None:
        return DetectedSource(
            provider_kind=final_direct.provider_kind,
            provider_key=final_direct.provider_key,
            config=final_direct.config,
            suggested_name=final_direct.suggested_name,
            confidence="html_embed",
        )

    return detect_from_html(response.text, base_url=final_url, registry=registry)
