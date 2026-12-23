from datetime import UTC, datetime
import json
from pathlib import Path

import httpx
import pytest
import respx

from app.modules.sources.domain.entities.posting_dto import EmploymentType, WorkMode
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderHttpError,
    ProviderPayloadError,
)
from app.modules.sources.infrastructure.providers.smartrecruiters import (
    SmartRecruitersConfig,
    SmartRecruitersProvider,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_smartrecruiters_lists_fetches_detail_and_normalizes() -> None:
    list_payload = json.loads((FIXTURES / "smartrecruiters_list.json").read_text(encoding="utf-8"))
    detail_payload = json.loads(
        (FIXTURES / "smartrecruiters_detail.json").read_text(encoding="utf-8")
    )

    respx.get("https://api.smartrecruiters.com/v1/companies/GlobalRetail/postings").mock(
        return_value=httpx.Response(200, json=list_payload)
    )
    detail_route = respx.get(
        "https://api.smartrecruiters.com/v1/companies/GlobalRetail/postings/744000012345"
    ).mock(return_value=httpx.Response(200, json=detail_payload))

    provider = SmartRecruitersProvider()
    cfg = SmartRecruitersConfig(company_identifier="GlobalRetail")
    assert provider.build_provider_key(cfg) == "globalretail"

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    assert detail_route.call_count == 1
    assert ctx.http_requests == 2
    assert len(raws) == 1

    norm = provider.normalize(raws[0])
    assert norm.external_id == "744000012345"
    assert norm.title == "Senior Platform Engineer"
    assert norm.company_name == "GlobalRetail AG"
    assert norm.requisition_id == "REF-8812A"
    assert norm.department == "Core Platform"
    assert norm.employment_type == EmploymentType.FULL_TIME
    assert norm.work_mode == WorkMode.HYBRID
    assert norm.locations[0].raw == "Munich, Bavaria, DE"
    assert norm.published_at == datetime(2026, 8, 20, 10, 15, tzinfo=UTC)
    assert (
        norm.posting_url
        == "https://jobs.smartrecruiters.com/GlobalRetail/744000012345-senior-platform-engineer"
    )
    assert (
        norm.apply_url
        == "https://jobs.smartrecruiters.com/oneclick-ui/company/GlobalRetail/publication/744000012345"
    )
    assert "Design high-throughput Python services." in norm.description_text
    assert "4+ years Python & Kubernetes" in norm.description_text
    assert "Relocation support available." in norm.description_text
    assert norm.salary is None


@respx.mock
async def test_smartrecruiters_pagination_deduplication_and_404_detail_skip() -> None:
    provider = SmartRecruitersProvider()
    provider.PAGE_LIMIT = 2

    page1 = {
        "limit": 2,
        "offset": 0,
        "totalFound": 3,
        "content": [
            {"id": "1", "name": "Role 1"},
            {"id": "2", "name": "Role 2 (gone)"},
        ],
    }
    page2 = {
        "limit": 2,
        "offset": 2,
        "totalFound": 3,
        "content": [
            {"id": "1", "name": "Role 1 duplicate"},
            {"id": "3", "name": "Role 3", "location": {"remote": True}},
        ],
    }

    list_route = respx.get("https://api.smartrecruiters.com/v1/companies/acme/postings").mock(
        side_effect=[
            httpx.Response(200, json=page1),
            httpx.Response(200, json=page2),
        ]
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/acme/postings/1").mock(
        return_value=httpx.Response(
            200,
            json={
                "id": "1",
                "name": "Role 1",
                "jobAd": {"sections": {"jobDescription": {"text": "<p>Desc 1</p>"}}},
            },
        )
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/acme/postings/2").mock(
        return_value=httpx.Response(404, text="Not Found")
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/acme/postings/3").mock(
        return_value=httpx.Response(
            200,
            json={
                "id": "3",
                "name": "Role 3",
                "location": {"remote": True},
                "jobAd": {"sections": {}},
            },
        )
    )

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [
            raw
            async for raw in provider.list_postings(
                SmartRecruitersConfig(company_identifier="acme"),
                ctx,
            )
        ]
    finally:
        await client.aclose()

    assert list_route.call_count == 2
    assert [r.external_id for r in raws] == ["1", "3"]
    norm3 = provider.normalize(raws[1])
    assert norm3.work_mode == WorkMode.REMOTE
    assert norm3.locations[0].raw == "Remote"
    assert norm3.locations[0].is_remote is True


@respx.mock
async def test_smartrecruiters_empty_rate_limit_http_errors_timeouts_and_invalid_payload() -> None:
    respx.get("https://api.smartrecruiters.com/v1/companies/empty/postings").mock(
        return_value=httpx.Response(
            200, json={"limit": 100, "offset": 0, "totalFound": 0, "content": []}
        )
    )
    route_429 = respx.get("https://api.smartrecruiters.com/v1/companies/limited/postings").mock(
        side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}),
            httpx.Response(200, json={"content": []}),
        ]
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/broken/postings").mock(
        return_value=httpx.Response(500, text="Server Error")
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/detailerr/postings").mock(
        return_value=httpx.Response(200, json={"content": [{"id": "99", "name": "Role"}]})
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/detailerr/postings/99").mock(
        return_value=httpx.Response(503, text="Unavailable")
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/timeout/postings").mock(
        side_effect=httpx.ReadTimeout("timed out")
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/bad/postings").mock(
        return_value=httpx.Response(200, json={"unexpected": True})
    )

    provider = SmartRecruitersProvider()
    retry_client = OutboundHttpClient(max_retries=2, base_backoff_seconds=0.01)
    try:
        assert [
            raw
            async for raw in provider.list_postings(
                SmartRecruitersConfig(company_identifier="limited"),
                ProviderContext(http_client=retry_client),
            )
        ] == []
        assert route_429.call_count == 2
    finally:
        await retry_client.aclose()

    client = OutboundHttpClient(max_retries=0)
    try:
        assert [
            raw
            async for raw in provider.list_postings(
                SmartRecruitersConfig(company_identifier="empty"),
                ProviderContext(http_client=client),
            )
        ] == []

        for slug, expected_code in (("broken", 500), ("detailerr", 503)):
            with pytest.raises(ProviderHttpError) as exc_info:
                _ = [
                    raw
                    async for raw in provider.list_postings(
                        SmartRecruitersConfig(company_identifier=slug),
                        ProviderContext(http_client=client),
                    )
                ]
            assert exc_info.value.status_code == expected_code

        with pytest.raises(httpx.ReadTimeout):
            _ = [
                raw
                async for raw in provider.list_postings(
                    SmartRecruitersConfig(company_identifier="timeout"),
                    ProviderContext(http_client=client),
                )
            ]

        with pytest.raises(ProviderPayloadError):
            _ = [
                raw
                async for raw in provider.list_postings(
                    SmartRecruitersConfig(company_identifier="bad"),
                    ProviderContext(http_client=client),
                )
            ]
    finally:
        await client.aclose()


@respx.mock
async def test_smartrecruiters_handles_integer_ids_and_null_ad_sections() -> None:
    respx.get("https://api.smartrecruiters.com/v1/companies/intco/postings").mock(
        return_value=httpx.Response(
            200,
            json={
                "limit": 100,
                "offset": 0,
                "totalFound": 1,
                "content": [
                    {
                        "id": 744000999,
                        "name": "Backend Engineer",
                        "refNumber": 12345,
                        "department": {"id": 2519492, "label": "Engineering"},
                        "typeOfEmployment": {"id": 1, "label": "Full-time"},
                    }
                ],
            },
        )
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/intco/postings/744000999").mock(
        return_value=httpx.Response(
            200,
            json={
                "id": 744000999,
                "name": "Backend Engineer",
                "refNumber": 12345,
                "department": {"id": 2519492, "label": "Engineering"},
                "typeOfEmployment": {"id": 1, "label": "Full-time"},
                "jobAd": {
                    "sections": {
                        "jobDescription": {"title": "Role", "text": "<p>Build APIs.</p>"},
                        "additionalInformation": None,
                    }
                },
            },
        )
    )

    provider = SmartRecruitersProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        raws = [
            raw
            async for raw in provider.list_postings(
                SmartRecruitersConfig(company_identifier="intco"),
                ProviderContext(http_client=client),
            )
        ]
    finally:
        await client.aclose()

    assert len(raws) == 1
    norm = provider.normalize(raws[0])
    assert norm.external_id == "744000999"
    assert norm.department == "Engineering"
    assert norm.employment_type == EmploymentType.FULL_TIME
    assert norm.requisition_id == "12345"
    assert "Build APIs." in norm.description_text
