from collections.abc import AsyncIterator

import httpx
from httpx import ASGITransport
import pytest
import respx

from app.config import Settings
from app.main import create_app
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.domain.entities.user_entity import User
from app.modules.companies.infrastructure.dependencies.infrastructure_dependencies import (
    get_company_logo_resolver,
    get_company_repository,
)
from app.modules.sources.infrastructure.dependencies.infrastructure_dependencies import (
    get_http_client,
    get_job_source_repository,
    get_scan_queue,
    get_scan_run_repository,
)
from app.shared.infrastructure.http_client import OutboundHttpClient
from app.shared.infrastructure.uow import get_uow
from tests.api.test_companies_endpoints import FakeCompanyRepository
from tests.conftest import FakeClock, FakeUnitOfWork
from tests.unit.test_scan_source_use_case import (
    FakeJobSourceRepository,
    FakeScanQueue,
    FakeScanRunRepository,
)


@pytest.fixture
async def sources_client(
    test_settings: Settings,
    fake_clock: FakeClock,
    sample_user: User,
    jwt_service: JwtService,
) -> AsyncIterator[
    tuple[httpx.AsyncClient, dict[str, str], FakeJobSourceRepository, FakeScanQueue]
]:
    company_repo = FakeCompanyRepository()
    source_repo = FakeJobSourceRepository()
    run_repo = FakeScanRunRepository()
    scan_queue = FakeScanQueue()
    uow = FakeUnitOfWork()

    class _NoopLogoResolver:
        async def resolve_logo_url(
            self,
            *,
            website_domain: str | None,
            careers_url: str | None = None,
        ) -> str | None:
            _ = website_domain, careers_url
            return None

    outbound_http = OutboundHttpClient(
        max_retries=0,
        resolver=lambda host: ["127.0.0.1"] if host == "internal.test" else ["93.184.216.34"],
    )

    app = create_app(settings=test_settings, clock=fake_clock)
    app.dependency_overrides[get_company_repository] = lambda: company_repo
    app.dependency_overrides[get_company_logo_resolver] = lambda: _NoopLogoResolver()
    app.dependency_overrides[get_http_client] = lambda: outbound_http
    app.dependency_overrides[get_job_source_repository] = lambda: source_repo
    app.dependency_overrides[get_scan_run_repository] = lambda: run_repo
    app.dependency_overrides[get_scan_queue] = lambda: scan_queue
    app.dependency_overrides[get_uow] = lambda: uow

    access = jwt_service.create_access_token(
        sample_user.id, sample_user.username, sample_user.email
    )
    headers = {"Authorization": f"Bearer {access.token}"}

    try:
        async with httpx.AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            yield client, headers, source_repo, scan_queue
    finally:
        await outbound_http.aclose()
        app.dependency_overrides.clear()


async def test_sources_requires_auth(
    sources_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobSourceRepository, FakeScanQueue
    ],
) -> None:
    client, _, _, _ = sources_client
    res = await client.get("/api/v1/sources")
    assert res.status_code == 401


async def test_detect_and_create_source_auto_creates_company(
    sources_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobSourceRepository, FakeScanQueue
    ],
) -> None:
    client, headers, source_repo, scan_queue = sources_client

    # Preview auto-detection
    detect_res = await client.post(
        "/api/v1/sources/detect",
        headers=headers,
        json={"url": "https://boards.greenhouse.io/stripe"},
    )
    assert detect_res.status_code == 200
    assert detect_res.json()["provider_kind"] == "greenhouse"
    assert detect_res.json()["provider_key"] == "stripe"

    # Create source directly from URL without company_id -> auto-creates company
    create_res = await client.post(
        "/api/v1/sources",
        headers=headers,
        json={"careers_url": "https://boards.greenhouse.io/stripe"},
    )
    assert create_res.status_code == 201
    source = create_res.json()
    assert source["provider_kind"] == "greenhouse"
    assert source["provider_key"] == "stripe"
    assert source["company_id"] is not None
    sid = source["id"]

    # Duplicate source -> 409
    dup_res = await client.post(
        "/api/v1/sources",
        headers=headers,
        json={"provider_kind": "greenhouse", "config": {"board_token": "stripe"}},
    )
    assert dup_res.status_code == 409

    # Trigger scan -> 202 enqueued, second call -> 202 already queued
    scan1 = await client.post(f"/api/v1/sources/{sid}/scan", headers=headers)
    assert scan1.status_code == 202
    assert scan1.json()["enqueued"] is True

    scan2 = await client.post(f"/api/v1/sources/{sid}/scan", headers=headers)
    assert scan2.status_code == 202
    assert scan2.json()["enqueued"] is False
    assert len(scan_queue.enqueued_order) == 1

    # Simulate paused failed source, then re-enable -> resets consecutive_failures
    stored = await source_repo.get_by_id(source_repo._sources[next(iter(source_repo._sources))].id)
    assert stored is not None
    stored.enabled = False
    stored.consecutive_failures = 5
    stored.last_error = "HTTP 503"
    await source_repo.update(stored)

    reenable = await client.patch(
        f"/api/v1/sources/{sid}",
        headers=headers,
        json={"enabled": True, "scan_interval_minutes": 120},
    )
    assert reenable.status_code == 200
    assert reenable.json()["enabled"] is True
    assert reenable.json()["consecutive_failures"] == 0
    assert reenable.json()["last_error"] is None
    assert reenable.json()["scan_interval_minutes"] == 120

    # Scan runs list (empty)
    runs = await client.get(f"/api/v1/sources/{sid}/runs", headers=headers)
    assert runs.status_code == 200
    assert runs.json()["total"] == 0

    # Delete source
    del_res = await client.delete(f"/api/v1/sources/{sid}", headers=headers)
    assert del_res.status_code == 204


async def test_register_and_detect_all_new_ats_providers(
    sources_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobSourceRepository, FakeScanQueue
    ],
) -> None:
    client, headers, _, _ = sources_client

    # Auto-detect & create via careers_url for all 5 new ATS providers
    url_cases = [
        ("https://apply.workable.com/acme-cloud", "workable", "acme-cloud"),
        ("https://nordictech.recruitee.com/", "recruitee", "nordictech"),
        ("https://fjord.teamtailor.com/jobs.rss", "teamtailor", "fjord"),
        ("https://careers.smartrecruiters.com/GlobalRetail", "smartrecruiters", "globalretail"),
        ("https://alpentech.jobs.personio.de/xml?language=en", "personio", "alpentech:en"),
    ]
    for url, expected_kind, expected_key in url_cases:
        det = await client.post("/api/v1/sources/detect", headers=headers, json={"url": url})
        assert det.status_code == 200
        assert det.json()["provider_kind"] == expected_kind
        assert det.json()["provider_key"] == expected_key

        created = await client.post(
            "/api/v1/sources",
            headers=headers,
            json={"careers_url": url},
        )
        assert created.status_code == 201
        body = created.json()
        assert body["provider_kind"] == expected_kind
        assert body["provider_key"] == expected_key

    # Explicit config registration for Teamtailor custom feed URL & inactive status
    custom_tt = await client.post(
        "/api/v1/sources",
        headers=headers,
        json={
            "provider_kind": "teamtailor",
            "config": {"feed_url": "https://careers.customco.example/jobs.rss"},
            "careers_url": "https://careers.customco.example/jobs",
            "display_name": "CustomCo Careers",
            "enabled": False,
        },
    )
    assert custom_tt.status_code == 201
    assert custom_tt.json()["provider_key"] == "careers.customco.example/jobs.rss"
    assert custom_tt.json()["enabled"] is False

    # Invalid provider config returns 422
    bad_cfg = await client.post(
        "/api/v1/sources",
        headers=headers,
        json={"provider_kind": "personio", "config": {"company_slug": "bad slug!"}},
    )
    assert bad_cfg.status_code == 422


@respx.mock
async def test_bulk_create_sources_and_bulk_schedule_update(
    sources_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobSourceRepository, FakeScanQueue
    ],
) -> None:
    client, headers, source_repo, scan_queue = sources_client

    # Pre-seed one existing source so we test existing-source duplicate detection
    pre = await client.post(
        "/api/v1/sources",
        headers=headers,
        json={"careers_url": "https://boards.greenhouse.io/stripe", "enabled": False},
    )
    assert pre.status_code == 201

    # Mock a company careers page that embeds a Teamtailor RSS feed, and an unsupported plain page
    respx.get("https://fjord.example.com/careers").mock(
        return_value=httpx.Response(
            200,
            text='<html><head><link rel="alternate" type="application/rss+xml" href="https://fjord.teamtailor.com/jobs.rss" /></head></html>',
        )
    )
    respx.get("https://plain.example.com/careers").mock(
        return_value=httpx.Response(200, text="<html><body><h1>No ATS here</h1></body></html>")
    )

    bulk_res = await client.post(
        "/api/v1/sources/bulk",
        headers=headers,
        json={
            "urls": [
                "https://apply.workable.com/acme-cloud",
                "https://fjord.example.com/careers",
                "https://alpentech.jobs.personio.de/xml?language=en",
                "https://apply.workable.com/acme-cloud/",  # duplicate in input list
                "https://boards.greenhouse.io/stripe",  # already exists in DB
                "https://plain.example.com/careers",  # unsupported ATS
                "http://127.0.0.1/careers",  # SSRF blocked
            ],
            "scan_interval_minutes": 120,
            "enabled": True,
            "enqueue_initial_scan": True,
        },
    )
    assert bulk_res.status_code == 200
    data = bulk_res.json()
    assert data["total"] == 7
    assert data["created"] == 3
    assert data["duplicates"] == 2
    assert data["failed"] == 2
    assert data["scans_enqueued"] == 3
    assert len(scan_queue.enqueued_order) == 3

    by_url = {item["url"]: item for item in data["results"]}
    assert by_url["https://apply.workable.com/acme-cloud"]["status"] == "created"
    assert by_url["https://apply.workable.com/acme-cloud"]["provider_kind"] == "workable"
    assert by_url["https://fjord.example.com/careers"]["status"] == "created"
    assert by_url["https://fjord.example.com/careers"]["provider_kind"] == "teamtailor"
    assert by_url["https://alpentech.jobs.personio.de/xml?language=en"]["status"] == "created"
    assert (
        by_url["https://alpentech.jobs.personio.de/xml?language=en"]["provider_kind"] == "personio"
    )
    assert by_url["https://apply.workable.com/acme-cloud/"]["status"] == "duplicate"
    assert by_url["https://boards.greenhouse.io/stripe"]["status"] == "duplicate"
    assert by_url["https://boards.greenhouse.io/stripe"]["source_id"] == pre.json()["id"]
    assert by_url["https://plain.example.com/careers"]["status"] == "failed"
    assert by_url["http://127.0.0.1/careers"]["status"] == "failed"

    # Verify newly created sources have scan_interval_minutes == 120
    created_ids = {item["source_id"] for item in data["results"] if item["status"] == "created"}
    for stored in source_repo._sources.values():
        if str(stored.id) in created_ids:
            assert stored.scan_interval_minutes == 120

    # Update periodic schedule for ONLY enabled sources -> 3 enabled updated, 1 disabled unchanged
    sched_enabled = await client.patch(
        "/api/v1/sources/schedule",
        headers=headers,
        json={"scan_interval_minutes": 180, "only_enabled": True},
    )
    assert sched_enabled.status_code == 200
    assert sched_enabled.json() == {"updated_count": 3, "scan_interval_minutes": 180}

    # Update periodic schedule for ALL sources -> all 4 updated
    sched_all = await client.patch(
        "/api/v1/sources/schedule",
        headers=headers,
        json={"scan_interval_minutes": 60, "only_enabled": False},
    )
    assert sched_all.status_code == 200
    assert sched_all.json() == {"updated_count": 4, "scan_interval_minutes": 60}
    assert all(s.scan_interval_minutes == 60 for s in source_repo._sources.values())

    # Invalid interval (< 15) -> 422
    bad_sched = await client.patch(
        "/api/v1/sources/schedule",
        headers=headers,
        json={"scan_interval_minutes": 5},
    )
    assert bad_sched.status_code == 422


async def test_supported_providers_endpoint_and_ats_scrapers_registration(
    sources_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobSourceRepository, FakeScanQueue
    ],
) -> None:
    client, headers, _, _ = sources_client

    providers_res = await client.get("/api/v1/sources/providers", headers=headers)
    assert providers_res.status_code == 200
    items = providers_res.json()["items"]
    by_kind = {item["provider_kind"]: item for item in items}

    assert by_kind["greenhouse"]["implementation"] == "native"
    assert by_kind["workday"]["implementation"] == "ats_scrapers"
    assert by_kind["workday"]["category"] == "ats"
    assert by_kind["workday"]["input_mode"] == "url"
    assert any(f["name"] == "target" for f in by_kind["workday"]["config_fields"])

    # Newly added ATSes, company sites, and job boards are exposed
    assert by_kind["oracle"]["category"] == "ats"
    assert by_kind["workable_marketplace"]["input_mode"] == "none"
    assert by_kind["apple"]["category"] == "company_site"
    assert by_kind["apple"]["input_mode"] == "none"
    assert by_kind["apple"]["config_fields"] == []
    assert by_kind["uber"]["category"] == "company_site"
    assert by_kind["remoteok"]["category"] == "job_board"

    # Browser-only scrapers stay gated out unless cloakbrowser is installed
    assert "meta" not in by_kind
    assert "tesla" not in by_kind

    # Detect and create Workday + BambooHR + Cornerstone + Apple + Uber sources via URL
    for url, expected_kind in [
        ("https://acme.wd5.myworkdayjobs.com/External", "workday"),
        ("https://acme.bamboohr.com/careers", "bamboohr"),
        ("https://henkel.csod.com/ux/ats/careersite/4/home?c=henkel", "cornerstone"),
        ("https://jobs.apple.com/en-us/search", "apple"),
        ("https://www.uber.com/us/en/careers/list/", "uber"),
    ]:
        det = await client.post("/api/v1/sources/detect", headers=headers, json={"url": url})
        assert det.status_code == 200
        assert det.json()["provider_kind"] == expected_kind

        created = await client.post("/api/v1/sources", headers=headers, json={"careers_url": url})
        assert created.status_code == 201
        assert created.json()["provider_kind"] == expected_kind

    # Single-source provider can also be created manually without passing a target
    created_amazon = await client.post(
        "/api/v1/sources",
        headers=headers,
        json={"provider_kind": "amazon", "config": {}},
    )
    assert created_amazon.status_code == 201
    assert created_amazon.json()["provider_key"] == "amazon"

    # Invalid manual config for Workday (slug instead of full URL) -> 422
    bad_wd = await client.post(
        "/api/v1/sources",
        headers=headers,
        json={"provider_kind": "workday", "config": {"target": "not-a-url"}},
    )
    assert bad_wd.status_code == 422
