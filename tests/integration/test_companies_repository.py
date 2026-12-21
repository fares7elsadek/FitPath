import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.companies.domain.entities.company_entity import (
    Company,
    CompanyAlias,
    normalize_company_name,
)
from app.modules.companies.infrastructure.repositories.sqlalchemy_company_repository import (
    SqlAlchemyCompanyRepository,
)
from app.shared.domain.pagination import PageParams

pytestmark = pytest.mark.integration


async def test_company_repository_crud_aliases_and_partial_domain_unique(
    db_session: AsyncSession,
) -> None:
    repo = SqlAlchemyCompanyRepository(db_session)

    c1 = await repo.create(
        Company(
            name="Meta Platforms, Inc.",
            normalized_name=normalize_company_name("Meta Platforms, Inc."),
            website_domain="meta.com",
        )
    )
    # Multiple NULL website_domain rows are permitted by the partial unique index
    c2 = await repo.create(
        Company(
            name="Stealth One",
            normalized_name="stealth one",
            website_domain=None,
        )
    )
    c3 = await repo.create(
        Company(
            name="Stealth Two",
            normalized_name="stealth two",
            website_domain=None,
        )
    )
    assert c2.id != c3.id

    await repo.add_alias(
        CompanyAlias(
            company_id=c1.id,
            alias="Facebook",
            alias_normalized="facebook",
        )
    )
    by_alias = await repo.get_by_alias_normalized("facebook")
    assert by_alias is not None and by_alias.id == c1.id

    items, total = await repo.list_companies(PageParams(page=1, size=10), query="meta")
    assert total == 1
    assert items[0].id == c1.id

    # Duplicate website_domain rejected
    with pytest.raises(IntegrityError):
        await repo.create(
            Company(
                name="Another Meta",
                normalized_name="another meta",
                website_domain="meta.com",
            )
        )
