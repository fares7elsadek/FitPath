from uuid import UUID

from app.modules.companies.domain.entities.company_entity import (
    Company,
    CompanyAlias,
    normalize_company_name,
    normalize_domain,
)
from app.modules.companies.domain.repository.company_repository import CompanyRepository
from app.modules.companies.infrastructure.logo_resolver import CompanyLogoResolver
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import (
    DuplicateException,
    NotFoundException,
    ValidationException,
)
from app.shared.domain.pagination import Page, PageParams
from app.shared.domain.uow import UnitOfWork


class CompanyService:
    def __init__(
        self,
        company_repo: CompanyRepository,
        uow: UnitOfWork,
        clock: Clock | None = None,
        logo_resolver: CompanyLogoResolver | None = None,
    ) -> None:
        self.company_repo = company_repo
        self.uow = uow
        self.clock: Clock = clock or SystemClock()
        self.logo_resolver = logo_resolver

    async def _resolve_logo(
        self,
        *,
        explicit_logo_url: str | None,
        website_domain: str | None,
        careers_url: str | None,
    ) -> str | None:
        if explicit_logo_url and explicit_logo_url.strip():
            return explicit_logo_url.strip()
        if self.logo_resolver is None:
            return None
        return await self.logo_resolver.resolve_logo_url(
            website_domain=website_domain,
            careers_url=careers_url,
        )

    async def create_company(
        self,
        *,
        name: str,
        website_domain: str | None = None,
        careers_url: str | None = None,
        logo_url: str | None = None,
        notes: str | None = None,
    ) -> Company:
        normalized = normalize_company_name(name)
        if not normalized:
            raise ValidationException("Company name must contain alphanumeric characters.")

        if await self.company_repo.get_by_normalized_name(normalized) is not None:
            raise DuplicateException("company", name)

        norm_domain = normalize_domain(website_domain)
        if (
            norm_domain is not None
            and await self.company_repo.get_by_domain(norm_domain) is not None
        ):
            raise DuplicateException("company domain", norm_domain)

        cleaned_careers = careers_url.strip() if careers_url else None
        resolved_logo = await self._resolve_logo(
            explicit_logo_url=logo_url,
            website_domain=norm_domain,
            careers_url=cleaned_careers,
        )

        now = self.clock.now()
        company = Company(
            name=name.strip(),
            normalized_name=normalized,
            website_domain=norm_domain,
            careers_url=cleaned_careers,
            logo_url=resolved_logo,
            notes=notes,
            created_at=now,
            updated_at=now,
        )
        created = await self.company_repo.create(company)
        await self.uow.commit()
        return created

    async def get_or_create_by_name(
        self,
        *,
        name: str,
        careers_url: str | None = None,
    ) -> Company:
        """Resolve an existing company by normalized name or alias, or create one."""
        normalized = normalize_company_name(name)
        if not normalized:
            raise ValidationException("Company name must contain alphanumeric characters.")

        existing = await self.company_repo.get_by_normalized_name(normalized)
        if existing is not None:
            return existing

        by_alias = await self.company_repo.get_by_alias_normalized(normalized)
        if by_alias is not None:
            return by_alias

        cleaned_careers = careers_url.strip() if careers_url else None
        resolved_logo = await self._resolve_logo(
            explicit_logo_url=None,
            website_domain=None,
            careers_url=cleaned_careers,
        )

        now = self.clock.now()
        company = Company(
            name=name.strip(),
            normalized_name=normalized,
            careers_url=cleaned_careers,
            logo_url=resolved_logo,
            created_at=now,
            updated_at=now,
        )
        return await self.company_repo.create(company)

    async def get_company(self, company_id: UUID) -> Company:
        company = await self.company_repo.get_by_id(company_id)
        if company is None:
            raise NotFoundException("company", company_id)
        return company

    async def list_companies(
        self,
        params: PageParams,
        query: str | None = None,
    ) -> Page[Company]:
        items, total = await self.company_repo.list_companies(params=params, query=query)
        return Page.create(items=items, total=total, params=params)

    async def update_company(
        self,
        company_id: UUID,
        *,
        name: str | None = None,
        website_domain: str | None = None,
        careers_url: str | None = None,
        logo_url: str | None = None,
        notes: str | None = None,
        fields_set: set[str] | None = None,
    ) -> Company:
        company = await self.get_company(company_id)
        provided = fields_set if fields_set is not None else set()
        domain_changed = False

        if name is not None:
            normalized = normalize_company_name(name)
            if not normalized:
                raise ValidationException("Company name must contain alphanumeric characters.")
            existing = await self.company_repo.get_by_normalized_name(normalized)
            if existing is not None and existing.id != company.id:
                raise DuplicateException("company", name)
            company.name = name.strip()
            company.normalized_name = normalized

        if "website_domain" in provided or website_domain is not None:
            norm_domain = normalize_domain(website_domain)
            if norm_domain is not None:
                existing_dom = await self.company_repo.get_by_domain(norm_domain)
                if existing_dom is not None and existing_dom.id != company.id:
                    raise DuplicateException("company domain", norm_domain)
            domain_changed = norm_domain != company.website_domain
            company.website_domain = norm_domain

        if "careers_url" in provided or careers_url is not None:
            company.careers_url = careers_url.strip() if careers_url else None

        if "logo_url" in provided:
            company.logo_url = logo_url.strip() if logo_url and logo_url.strip() else None
        elif domain_changed and not company.logo_url:
            company.logo_url = await self._resolve_logo(
                explicit_logo_url=None,
                website_domain=company.website_domain,
                careers_url=company.careers_url,
            )

        if "notes" in provided or notes is not None:
            company.notes = notes

        updated = await self.company_repo.update(company)
        await self.uow.commit()
        return updated

    async def delete_company(self, company_id: UUID) -> None:
        deleted = await self.company_repo.delete(company_id)
        if not deleted:
            raise NotFoundException("company", company_id)
        await self.uow.commit()

    async def add_alias(self, company_id: UUID, alias: str) -> CompanyAlias:
        await self.get_company(company_id)
        normalized = normalize_company_name(alias)
        if not normalized:
            raise ValidationException("Alias must contain alphanumeric characters.")

        if await self.company_repo.get_by_alias_normalized(normalized) is not None:
            raise DuplicateException("company alias", alias)

        created = await self.company_repo.add_alias(
            CompanyAlias(
                company_id=company_id,
                alias=alias.strip(),
                alias_normalized=normalized,
            )
        )
        await self.uow.commit()
        return created

    async def delete_alias(self, company_id: UUID, alias_id: UUID) -> None:
        deleted = await self.company_repo.delete_alias(company_id, alias_id)
        if not deleted:
            raise NotFoundException("company alias", alias_id)
        await self.uow.commit()
