import httpx
import pytest
import respx

from app.modules.sources.domain.entities.source_entity import ProviderKind
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.modules.sources.infrastructure.providers.detect import (
    detect_from_html,
    detect_from_url_only,
    detect_source_from_url,
)
from app.shared.infrastructure.http_client import OutboundHttpClient


@pytest.mark.parametrize(
    ("url", "kind", "key", "cfg"),
    [
        (
            "https://boards.greenhouse.io/stripe",
            ProviderKind.GREENHOUSE,
            "stripe",
            {"board_token": "stripe"},
        ),
        (
            "https://job-boards.greenhouse.io/Anthropic/jobs/12345",
            ProviderKind.GREENHOUSE,
            "anthropic",
            {"board_token": "Anthropic"},
        ),
        (
            "https://boards.greenhouse.io/embed/job_board?for=airbnb",
            ProviderKind.GREENHOUSE,
            "airbnb",
            {"board_token": "airbnb"},
        ),
        (
            "https://job-boards.eu.greenhouse.io/navvis",
            ProviderKind.GREENHOUSE,
            "navvis",
            {"board_token": "navvis"},
        ),
        (
            "https://boards.eu.greenhouse.io/n26/jobs/98765",
            ProviderKind.GREENHOUSE,
            "n26",
            {"board_token": "n26"},
        ),
        (
            "https://job-boards.us.greenhouse.io/acme",
            ProviderKind.GREENHOUSE,
            "acme",
            {"board_token": "acme"},
        ),
        (
            "https://boards.eu.greenhouse.io/embed/job_board?for=celonis",
            ProviderKind.GREENHOUSE,
            "celonis",
            {"board_token": "celonis"},
        ),
        (
            "https://boards-api.greenhouse.io/v1/boards/navvis/jobs",
            ProviderKind.GREENHOUSE,
            "navvis",
            {"board_token": "navvis"},
        ),
        (
            "https://jobs.lever.co/figma",
            ProviderKind.LEVER,
            "figma",
            {"site": "figma", "region": "us"},
        ),
        (
            "https://jobs.us.lever.co/figma",
            ProviderKind.LEVER,
            "figma",
            {"site": "figma", "region": "us"},
        ),
        (
            "https://jobs.eu.lever.co/spotify/abc-123",
            ProviderKind.LEVER,
            "eu:spotify",
            {"site": "spotify", "region": "eu"},
        ),
        (
            "https://jobs.ashbyhq.com/linear",
            ProviderKind.ASHBY,
            "linear",
            {"board_name": "linear"},
        ),
        (
            "https://apply.workable.com/acme-cloud/j/A1B2C3/",
            ProviderKind.WORKABLE,
            "acme-cloud",
            {"account_slug": "acme-cloud"},
        ),
        (
            "https://apply.workable.com/api/v1/widget/accounts/acme-cloud",
            ProviderKind.WORKABLE,
            "acme-cloud",
            {"account_slug": "acme-cloud"},
        ),
        (
            "https://acme-cloud.workable.com",
            ProviderKind.WORKABLE,
            "acme-cloud",
            {"account_slug": "acme-cloud"},
        ),
        (
            "https://nordictech.recruitee.com/o/backend-engineer",
            ProviderKind.RECRUITEE,
            "nordictech",
            {"subdomain": "nordictech"},
        ),
        (
            "https://fjord.teamtailor.com/jobs.rss",
            ProviderKind.TEAMTAILOR,
            "fjord",
            {"company_slug": "fjord"},
        ),
        (
            "https://careers.smartrecruiters.com/GlobalRetail",
            ProviderKind.SMARTRECRUITERS,
            "globalretail",
            {"company_identifier": "GlobalRetail"},
        ),
        (
            "https://jobs.smartrecruiters.com/GlobalRetail/744000012345-role",
            ProviderKind.SMARTRECRUITERS,
            "globalretail",
            {"company_identifier": "GlobalRetail"},
        ),
        (
            "https://api.smartrecruiters.com/v1/companies/GlobalRetail/postings",
            ProviderKind.SMARTRECRUITERS,
            "globalretail",
            {"company_identifier": "GlobalRetail"},
        ),
        (
            "https://alpentech.jobs.personio.de/xml?language=en",
            ProviderKind.PERSONIO,
            "alpentech:en",
            {"company_slug": "alpentech", "domain": "de", "language": "en"},
        ),
        (
            "https://alpentech.jobs.personio.com/job/2800938",
            ProviderKind.PERSONIO,
            "com:alpentech",
            {"company_slug": "alpentech", "domain": "com"},
        ),
    ],
)
def test_detect_from_url_only(
    url: str,
    kind: ProviderKind,
    key: str,
    cfg: dict[str, str],
) -> None:
    detected = detect_from_url_only(url)
    assert detected is not None
    assert detected.provider_kind == kind
    assert detected.provider_key == key
    assert detected.config == cfg
    assert detected.confidence == "direct_url"


def test_detect_from_html_embeds() -> None:
    gh_html = (
        '<html><body><script src="https://boards.greenhouse.io/embed/job_board/js?for=datadog">'
        "</script></body></html>"
    )
    gh = detect_from_html(gh_html)
    assert gh is not None
    assert gh.provider_kind == ProviderKind.GREENHOUSE
    assert gh.provider_key == "datadog"

    gh_eu_html = (
        '<html><body><a href="https://job-boards.eu.greenhouse.io/navvis">Careers</a></body></html>'
    )
    gh_eu = detect_from_html(gh_eu_html)
    assert gh_eu is not None
    assert gh_eu.provider_kind == ProviderKind.GREENHOUSE
    assert gh_eu.provider_key == "navvis"

    ashby_html = '<html><body><iframe src="https://jobs.ashbyhq.com/vercel"></iframe></body></html>'
    ashby = detect_from_html(ashby_html)
    assert ashby is not None
    assert ashby.provider_kind == ProviderKind.ASHBY
    assert ashby.provider_key == "vercel"

    workable = detect_from_html(
        '<html><body><a href="https://apply.workable.com/acme-cloud/">Jobs</a></body></html>'
    )
    assert workable is not None
    assert workable.provider_kind == ProviderKind.WORKABLE
    assert workable.provider_key == "acme-cloud"

    recruitee = detect_from_html(
        '<html><body><iframe src="https://nordictech.recruitee.com/"></iframe></body></html>'
    )
    assert recruitee is not None
    assert recruitee.provider_kind == ProviderKind.RECRUITEE
    assert recruitee.provider_key == "nordictech"

    teamtailor = detect_from_html(
        '<html><head><link rel="alternate" type="application/rss+xml" href="https://fjord.teamtailor.com/jobs.rss"/></head></html>'
    )
    assert teamtailor is not None
    assert teamtailor.provider_kind == ProviderKind.TEAMTAILOR
    assert teamtailor.provider_key == "fjord"

    sr = detect_from_html(
        '<html><body><a href="https://careers.smartrecruiters.com/GlobalRetail">Careers</a></body></html>'
    )
    assert sr is not None
    assert sr.provider_kind == ProviderKind.SMARTRECRUITERS
    assert sr.provider_key == "globalretail"

    personio = detect_from_html(
        '<html><body><a href="https://alpentech.jobs.personio.de/">Open positions</a></body></html>'
    )
    assert personio is not None
    assert personio.provider_kind == ProviderKind.PERSONIO
    assert personio.provider_key == "alpentech"

    plain_html = "<html><body><h1>No ATS here</h1></body></html>"
    assert detect_from_html(plain_html) is None


@respx.mock
async def test_detect_source_from_url_fetches_embed_html() -> None:
    respx.get("https://acme.example.com/careers").mock(
        return_value=httpx.Response(
            200,
            text='<a href="https://jobs.lever.co/acme-corp">Open roles</a>',
        )
    )
    client = OutboundHttpClient(
        max_retries=0,
        resolver=lambda _: ["93.184.216.34"],
    )
    try:
        detected = await detect_source_from_url("https://acme.example.com/careers", client)
        assert detected is not None
        assert detected.provider_kind == ProviderKind.LEVER
        assert detected.provider_key == "acme-corp"
        assert detected.confidence == "html_embed"
    finally:
        await client.aclose()


@pytest.mark.parametrize(
    ("url", "expected_kind", "expected_target"),
    [
        (
            "https://acme.wd5.myworkdayjobs.com/External",
            ProviderKind.WORKDAY,
            "https://acme.wd5.myworkdayjobs.com/External",
        ),
        (
            "https://acme.bamboohr.com/careers",
            ProviderKind.BAMBOOHR,
            "acme",
        ),
        (
            "https://acme.breezy.hr/",
            ProviderKind.BREEZY,
            "acme",
        ),
        (
            "https://careers-acme.icims.com/jobs/intro",
            ProviderKind.ICIMS,
            "acme",
        ),
        (
            "https://ats.rippling.com/acme/jobs",
            ProviderKind.RIPPLING,
            "acme",
        ),
        (
            "https://jobs.gem.com/acme",
            ProviderKind.GEM,
            "acme",
        ),
        (
            "https://acme.pinpointhq.com/",
            ProviderKind.PINPOINT,
            "acme",
        ),
        (
            "https://jobs.jobvite.com/acme/jobs",
            ProviderKind.JOBVITE,
            "acme",
        ),
        (
            "https://acme.applytojob.com/apply",
            ProviderKind.JAZZHR,
            "acme",
        ),
        (
            "https://recruiting.paylocity.com/recruiting/jobs/All/11111111-2222-3333-4444-555555555555",
            ProviderKind.PAYLOCITY,
            "11111111-2222-3333-4444-555555555555",
        ),
        (
            "https://recruiting.ultipro.com/ACM1001/JobBoard/11111111-2222-3333-4444-555555555555",
            ProviderKind.UKG,
            "https://recruiting.ultipro.com/ACM1001/JobBoard/11111111-2222-3333-4444-555555555555",
        ),
        (
            "https://jobs.dayforcehcm.com/en-US/acme/CANDIDATEPORTAL",
            ProviderKind.DAYFORCE,
            "acme/CANDIDATEPORTAL",
        ),
        (
            "https://phg.tbe.taleo.net/phg01/ats/careers/v2/searchResults?org=ACME&cws=37",
            ProviderKind.TALEO,
            "https://phg.tbe.taleo.net/phg01/ats/careers/v2/searchResults?org=ACME&cws=37",
        ),
        (
            "https://acme.taleo.net/careersection/ex/jobsearch.ftl",
            ProviderKind.TALEO_ENTERPRISE,
            "acme.taleo.net/ex",
        ),
        (
            "https://apply.clearcompany.com/acme",
            ProviderKind.CLEARCOMPANY,
            "acme",
        ),
        (
            "https://acme.career.softgarden.de/",
            ProviderKind.SOFTGARDEN,
            "acme",
        ),
        (
            "https://join.com/companies/acme",
            ProviderKind.JOIN_COM,
            "acme",
        ),
        (
            "https://www.careers-page.com/acme",
            ProviderKind.MANATAL,
            "acme",
        ),
        (
            "https://careers.hireology.com/acme",
            ProviderKind.HIREOLOGY,
            "acme",
        ),
        (
            "https://acme.zohorecruit.com/jobs/Careers",
            ProviderKind.ZOHO_RECRUIT,
            "https://acme.zohorecruit.com/jobs/Careers",
        ),
        (
            "https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=111&ccId=222&lang=en_US",
            ProviderKind.ADP,
            "https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=111&ccId=222&lang=en_US",
        ),
        (
            "https://henkel.csod.com/ux/ats/careersite/4/home?c=henkel",
            ProviderKind.CORNERSTONE,
            "henkel",
        ),
        (
            "https://career5.successfactors.eu/career?company=AcmeCorp",
            ProviderKind.SUCCESSFACTORS,
            "https://career5.successfactors.eu/career?company=AcmeCorp",
        ),
        (
            "https://acme.hire.trakstar.com/",
            ProviderKind.RECRUITERBOX,
            "acme",
        ),
        (
            "https://nvidia.eightfold.ai/careers?domain=nvidia.com",
            ProviderKind.EIGHTFOLD,
            "nvidia",
        ),
    ],
)
def test_detect_from_url_only_ats_scrapers_tier1(
    url: str,
    expected_kind: ProviderKind,
    expected_target: str,
) -> None:
    detected = detect_from_url_only(url)
    assert detected is not None
    assert detected.provider_kind == expected_kind
    assert detected.config["target"] == expected_target
    assert detected.confidence == "direct_url"


def test_detect_from_url_only_extracts_extra_options_and_detects_new_providers() -> None:
    csod = detect_from_url_only("https://henkel.csod.com/ux/ats/careersite/4/home?c=henkel")
    assert csod is not None
    assert csod.config["options"] == {"site_id": 4}

    ef = detect_from_url_only("https://nvidia.eightfold.ai/careers?domain=nvidia.com")
    assert ef is not None
    assert ef.config["options"] == {"domain": "nvidia.com"}

    # Newly enabled ATS platforms (Oracle, Avature, Comeet, Homerun, Factorial, Gupy, Wantedly)
    oracle = detect_from_url_only(
        "https://acme.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1"
    )
    assert oracle is not None
    assert oracle.provider_kind == ProviderKind.ORACLE

    avature = detect_from_url_only("https://bloomberg.avature.net/careers")
    assert avature is not None
    assert avature.provider_kind == ProviderKind.AVATURE
    assert avature.config["target"] == "bloomberg"

    comeet = detect_from_url_only("https://www.comeet.com/jobs/enlightenergy/99.006")
    assert comeet is not None
    assert comeet.provider_kind == ProviderKind.COMEET
    assert comeet.config["target"] == "enlightenergy/99.006"

    homerun = detect_from_url_only("https://acme.homerun.co/")
    assert homerun is not None
    assert homerun.provider_kind == ProviderKind.HOMERUN
    assert homerun.config["target"] == "acme"

    gupy = detect_from_url_only("https://acme.gupy.io/")
    assert gupy is not None
    assert gupy.provider_kind == ProviderKind.GUPY
    assert gupy.config["target"] == "acme"

    wantedly = detect_from_url_only("https://www.wantedly.com/companies/acme")
    assert wantedly is not None
    assert wantedly.provider_kind == ProviderKind.WANTEDLY
    assert wantedly.config["target"] == "acme"

    # Company-specific career sites (Apple, Uber, Amazon, Google, Shopify, TikTok)
    for url, expected_kind, expected_target, expected_name in (
        ("https://jobs.apple.com/en-us/search", ProviderKind.APPLE, "apple", "Apple"),
        ("https://www.uber.com/us/en/careers/list/", ProviderKind.UBER, "uber", "Uber"),
        ("https://www.amazon.jobs/en/", ProviderKind.AMAZON, "amazon", "Amazon"),
        ("https://www.google.com/about/careers/applications/jobs/results/", ProviderKind.GOOGLE, "google", "Google"),
        ("https://www.shopify.com/careers", ProviderKind.SHOPIFY, "shopify", "Shopify"),
        ("https://careers.tiktok.com/position", ProviderKind.TIKTOK, "tiktok", "TikTok"),
        ("https://remoteok.com/remote-dev-jobs", ProviderKind.REMOTEOK, "remoteok", "Remote OK"),
        ("https://www.welcometothejungle.com/en/companies/acme/jobs", ProviderKind.WELCOMETOTHEJUNGLE, "acme", "Acme"),
    ):
        detected = detect_from_url_only(url)
        assert detected is not None, f"Failed to detect {url}"
        assert detected.provider_kind == expected_kind
        assert detected.config["target"] == expected_target
        assert detected.suggested_name == expected_name

    # Browser-only company sites (Meta, Tesla) return None when not registered
    assert detect_from_url_only("https://www.metacareers.com/jobs") is None
    assert detect_from_url_only("https://www.tesla.com/careers/search/") is None


def test_detect_from_html_finds_embedded_ats_scrapers_and_preserves_native_precedence() -> None:
    wd_html = (
        '<html><body><a href="https://acme.wd5.myworkdayjobs.com/External">View Jobs</a>'
        "</body></html>"
    )
    wd = detect_from_html(wd_html)
    assert wd is not None
    assert wd.provider_kind == ProviderKind.WORKDAY
    assert wd.confidence == "html_embed"
    assert wd.suggested_name == "Acme"

    # When both a native ATS and an ats-scrapers link appear, native takes precedence
    both_html = (
        '<html><body>'
        '<a href="https://acme.bamboohr.com/careers">Bamboo</a>'
        '<a href="https://boards.greenhouse.io/acme">Greenhouse</a>'
        "</body></html>"
    )
    both = detect_from_html(both_html)
    assert both is not None
    assert both.provider_kind == ProviderKind.GREENHOUSE
