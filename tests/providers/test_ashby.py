from decimal import Decimal
import json
from pathlib import Path

import httpx
import pytest
import respx

from app.modules.sources.domain.entities.posting_dto import EmploymentType, WorkMode
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderPayloadError,
)
from app.modules.sources.infrastructure.providers.ashby import (
    AshbyConfig,
    AshbyProvider,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_ashby_lists_and_normalizes_fixture() -> None:
    payload = json.loads((FIXTURES / "ashby_jobs.json").read_text(encoding="utf-8"))
    respx.get("https://api.ashbyhq.com/posting-api/job-board/acme").mock(
        return_value=httpx.Response(200, json=payload)
    )

    provider = AshbyProvider()
    cfg = AshbyConfig(board_name="acme")
    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    assert len(raws) == 1
    norm = provider.normalize(raws[0])
    assert norm.external_id == "ashby-job-001"
    assert norm.title == "Senior AI Engineer"
    assert norm.work_mode == WorkMode.HYBRID
    assert norm.employment_type == EmploymentType.FULL_TIME
    assert len(norm.locations) == 2
    assert norm.locations[1].is_remote is True
    assert norm.salary is not None
    assert norm.salary.min_amount == Decimal("180000")
    assert norm.salary.max_amount == Decimal("220000")
    assert norm.salary.currency == "USD"
    assert norm.department == "Applied AI"


@respx.mock
async def test_ashby_invalid_payload_raises_error() -> None:
    respx.get("https://api.ashbyhq.com/posting-api/job-board/bad").mock(
        return_value=httpx.Response(200, json={"jobs": [{"missing_id": True}]})
    )
    provider = AshbyProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        with pytest.raises(ProviderPayloadError):
            _ = [
                raw
                async for raw in provider.list_postings(
                    AshbyConfig(board_name="bad"),
                    ProviderContext(http_client=client),
                )
            ]
    finally:
        await client.aclose()
