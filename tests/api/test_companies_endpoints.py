from collections.abc import AsyncIterator
from uuid import UUID

import httpx
from httpx import ASGITransport
import pytest

from app.config import Settings
from app.main import create_app
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.domain.entities.user_entity import User
from app.modules.companies.domain.entities.company_entity import (
    Company,
    CompanyAlias,
    normalize_company_name,
)
from app.modules.companies.infrastructure.dependencies.infrastructure_dependencies import (
    get_company_logo_resolver,
    get_company_repository,
)
from app.shared.domain.exceptions import NotFoundException
from app.shared.domain.pagination import PageParams
from app.shared.infrastructure.uow import get_uow
from tests.conftest import FakeClock, FakeUnitOfWork


class FakeCompanyRepository:
    def __init__(self) -> None:
        self._companies: dict[UUID, Company] = {}

    async def create(self, company: Company) -> Company:
        stored = company.model_copy(deep=True)
        self._companies[stored.id] = stored
        return stored.model_copy(deep=True)

    async def get_by_id(self, company_id: UUID) -> Company | None:
        c = self._companies.get(company_id)
        return c.model_copy(deep=True) if c is not None else None

    async def get_by_normalized_name(self, normalized_name: str) -> Company | None:
        for c in self._companies.values():
            if c.normalized_name == normalized_name:
                return c.model_copy(deep=True)
        return None

    async def get_by_domain(self, website_domain: str) -> Company | None:
        for c in self._companies.values():
            if c.website_domain == website_domain:
                return c.model_copy(deep=True)
        return None

    async def get_by_alias_normalized(self, alias_normalized: str) -> Company | None:
        for c in self._companies.values():
            if any(a.alias_normalized == alias_normalized for a in c.aliases):
                return c.model_copy(deep=True)
        return None

    async def list_companies(
        self,
        params: PageParams,
        query: str | None = None,
    ) -> tuple[list[Company], int]:
        items = list(self._companies.values())
        if query and query.strip():
            q = normalize_company_name(query)
            items = [
                c
                for c in items
                if q in c.normalized_name or query.strip().lower() in c.name.lower()
            ]
        items.sort(key=lambda c: c.name.lower())
        return [
            c.model_copy(deep=True) for c in items[params.offset : params.offset + params.limit]
        ], len(items)

    async def update(self, company: Company) -> Company:
        if company.id not in self._companies:
            raise NotFoundException("company", company.id)
        stored = company.model_copy(deep=True)
        self._companies[stored.id] = stored
        return stored.model_copy(deep=True)

    async def delete(self, company_id: UUID) -> bool:
        return self._companies.pop(company_id, None) is not None

    async def add_alias(self, alias: CompanyAlias) -> CompanyAlias:
        c = self._companies[alias.company_id]
        stored = alias.model_copy(deep=True)
        c.aliases.append(stored)
        return stored.model_copy(deep=True)

    async def delete_alias(self, company_id: UUID, alias_id: UUID) -> bool:
        c = self._companies.get(company_id)
        if c is None:
            return False
        before = len(c.aliases)
        c.aliases = [a for a in c.aliases if a.id != alias_id]
        return len(c.aliases) < before


@pytest.fixture
async def companies_client(
    test_settings: Settings,
    fake_clock: FakeClock,
    sample_user: User,
    jwt_service: JwtService,
) -> AsyncIterator[tuple[httpx.AsyncClient, dict[str, str]]]:
    repo = FakeCompanyRepository()
    uow = FakeUnitOfWork()

    class _FakeLogoResolver:
        async def resolve_logo_url(
            self,
            *,
            website_domain: str | None,
            careers_url: str | None = None,
        ) -> str | None:
            _ = careers_url
            return f"https://{website_domain}/apple-touch-icon.png" if website_domain else None

    app = create_app(settings=test_settings, clock=fake_clock)
    app.dependency_overrides[get_company_repository] = lambda: repo
    app.dependency_overrides[get_company_logo_resolver] = lambda: _FakeLogoResolver()
    app.dependency_overrides[get_uow] = lambda: uow

    access = jwt_service.create_access_token(
        sample_user.id, sample_user.username, sample_user.email
    )
    headers = {"Authorization": f"Bearer {access.token}"}

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        yield client, headers

    app.dependency_overrides.clear()


async def test_companies_requires_auth(
    companies_client: tuple[httpx.AsyncClient, dict[str, str]],
) -> None:
    client, _ = companies_client
    res = await client.get("/api/v1/companies")
    assert res.status_code == 401


async def test_companies_crud_and_aliases(
    companies_client: tuple[httpx.AsyncClient, dict[str, str]],
) -> None:
    client, headers = companies_client

    create_res = await client.post(
        "/api/v1/companies",
        headers=headers,
        json={
            "name": "Stripe, Inc.",
            "website_domain": "https://www.stripe.com/careers",
            "careers_url": "https://stripe.com/jobs",
        },
    )
    assert create_res.status_code == 201
    company = create_res.json()
    assert company["normalized_name"] == "stripe"
    assert company["website_domain"] == "stripe.com"
    assert company["logo_url"] == "https://stripe.com/apple-touch-icon.png"
    cid = company["id"]

    # Duplicate normalized name -> 409
    dup_res = await client.post(
        "/api/v1/companies",
        headers=headers,
        json={"name": "STRIPE LLC"},
    )
    assert dup_res.status_code == 409

    # Add & list alias
    alias_res = await client.post(
        f"/api/v1/companies/{cid}/aliases",
        headers=headers,
        json={"alias": "Stripe Payments"},
    )
    assert alias_res.status_code == 201
    alias_id = alias_res.json()["id"]

    get_res = await client.get(f"/api/v1/companies/{cid}", headers=headers)
    assert get_res.status_code == 200
    assert len(get_res.json()["aliases"]) == 1

    # Search
    list_res = await client.get("/api/v1/companies?q=str", headers=headers)
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 1

    # Update
    patch_res = await client.patch(
        f"/api/v1/companies/{cid}",
        headers=headers,
        json={"notes": "Top target"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["notes"] == "Top target"

    # Delete alias & company
    del_alias = await client.delete(f"/api/v1/companies/{cid}/aliases/{alias_id}", headers=headers)
    assert del_alias.status_code == 204

    del_co = await client.delete(f"/api/v1/companies/{cid}", headers=headers)
    assert del_co.status_code == 204
