from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    JobDecisionOverride,
    JobFilterEvaluation,
    RuleResult,
    UnknownVisaPolicy,
)
from app.modules.filtering.infrastructure.models.filter_model import (
    FilterProfileModel,
    JobDecisionOverrideModel,
    JobFilterEvaluationModel,
)
from app.modules.jobs.domain.entities.job_entity import FilterDecision


class SqlAlchemyFilterRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    @staticmethod
    def _to_profile(m: FilterProfileModel) -> FilterProfile:
        return FilterProfile(
            id=m.id,
            user_id=m.user_id,
            home_country_code=m.home_country_code,
            target_role_families=list(m.target_role_families or []),
            include_title_keywords=list(m.include_title_keywords or []),
            exclude_title_keywords=list(m.exclude_title_keywords or []),
            excluded_seniority=list(m.excluded_seniority or []),
            years_of_experience=m.years_of_experience,
            experience_tolerance_years=m.experience_tolerance_years,
            known_skills=list(m.known_skills or []),
            known_languages=list(m.known_languages or []),
            accepted_work_modes=list(m.accepted_work_modes or []),
            relocation_regions=list(m.relocation_regions or []),
            excluded_employment_types=list(m.excluded_employment_types or []),
            unknown_visa_policy=UnknownVisaPolicy(m.unknown_visa_policy),
            respect_remote_scope=m.respect_remote_scope,
            version=m.version,
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    @staticmethod
    def _to_evaluation(m: JobFilterEvaluationModel) -> JobFilterEvaluation:
        return JobFilterEvaluation(
            job_id=m.job_id,
            user_id=m.user_id,
            decision=FilterDecision(m.decision),
            rule_results=[RuleResult.from_dict(r) for r in (m.rule_results or [])],
            extracted_facts=dict(m.extracted_facts or {}),
            profile_version=m.profile_version,
            rules_version=m.rules_version,
            evaluated_at=m.evaluated_at,
        )

    @staticmethod
    def _to_override(m: JobDecisionOverrideModel) -> JobDecisionOverride:
        return JobDecisionOverride(
            job_id=m.job_id,
            user_id=m.user_id,
            decision=FilterDecision(m.decision),
            note=m.note,
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    async def get_profile_by_user_id(self, user_id: UUID) -> FilterProfile | None:
        stmt = select(FilterProfileModel).where(FilterProfileModel.user_id == user_id)
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        return self._to_profile(model) if model is not None else None

    async def get_or_create_profile(self, user_id: UUID) -> FilterProfile:
        existing = await self.get_profile_by_user_id(user_id)
        if existing is not None:
            return existing

        defaults = FilterProfile(user_id=user_id)
        now = datetime.now(UTC)
        stmt = (
            pg_insert(FilterProfileModel)
            .values(
                id=defaults.id,
                user_id=user_id,
                home_country_code=defaults.home_country_code,
                target_role_families=defaults.target_role_families,
                include_title_keywords=defaults.include_title_keywords,
                exclude_title_keywords=defaults.exclude_title_keywords,
                excluded_seniority=defaults.excluded_seniority,
                years_of_experience=defaults.years_of_experience,
                experience_tolerance_years=defaults.experience_tolerance_years,
                known_skills=defaults.known_skills,
                known_languages=defaults.known_languages,
                accepted_work_modes=defaults.accepted_work_modes,
                relocation_regions=defaults.relocation_regions,
                excluded_employment_types=defaults.excluded_employment_types,
                unknown_visa_policy=defaults.unknown_visa_policy.value,
                respect_remote_scope=defaults.respect_remote_scope,
                version=defaults.version,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(constraint="uq_job_filter_profiles_user_id")
        )
        await self.session.execute(stmt)
        await self.session.flush()
        created = await self.get_profile_by_user_id(user_id)
        assert created is not None
        return created

    async def update_profile(self, profile: FilterProfile) -> FilterProfile:
        stmt = select(FilterProfileModel).where(FilterProfileModel.user_id == profile.user_id)
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        if model is None:
            await self.get_or_create_profile(profile.user_id)
            model = (await self.session.execute(stmt)).scalar_one()

        model.home_country_code = profile.home_country_code.upper()
        model.target_role_families = list(profile.target_role_families)
        model.include_title_keywords = list(profile.include_title_keywords)
        model.exclude_title_keywords = list(profile.exclude_title_keywords)
        model.excluded_seniority = list(profile.excluded_seniority)
        model.years_of_experience = profile.years_of_experience
        model.experience_tolerance_years = profile.experience_tolerance_years
        model.known_skills = list(profile.known_skills)
        model.known_languages = list(profile.known_languages)
        model.accepted_work_modes = list(profile.accepted_work_modes)
        model.relocation_regions = list(profile.relocation_regions)
        model.excluded_employment_types = list(profile.excluded_employment_types)
        model.unknown_visa_policy = profile.unknown_visa_policy.value
        model.respect_remote_scope = profile.respect_remote_scope
        model.version = profile.version
        model.updated_at = profile.updated_at
        await self.session.flush()
        return self._to_profile(model)

    async def list_all_profiles(self) -> list[FilterProfile]:
        rows = (await self.session.execute(select(FilterProfileModel))).scalars().all()
        return [self._to_profile(m) for m in rows]

    async def upsert_evaluation(
        self, evaluation: JobFilterEvaluation
    ) -> JobFilterEvaluation:
        serialized_rules = [r.to_dict() for r in evaluation.rule_results]
        stmt = (
            pg_insert(JobFilterEvaluationModel)
            .values(
                job_id=evaluation.job_id,
                user_id=evaluation.user_id,
                decision=evaluation.decision.value,
                rule_results=serialized_rules,
                extracted_facts=evaluation.extracted_facts,
                profile_version=evaluation.profile_version,
                rules_version=evaluation.rules_version,
                evaluated_at=evaluation.evaluated_at,
            )
            .on_conflict_do_update(
                index_elements=[JobFilterEvaluationModel.job_id],
                set_={
                    "user_id": evaluation.user_id,
                    "decision": evaluation.decision.value,
                    "rule_results": serialized_rules,
                    "extracted_facts": evaluation.extracted_facts,
                    "profile_version": evaluation.profile_version,
                    "rules_version": evaluation.rules_version,
                    "evaluated_at": evaluation.evaluated_at,
                },
            )
        )
        await self.session.execute(stmt)
        await self.session.flush()
        return evaluation

    async def get_evaluation(self, job_id: UUID) -> JobFilterEvaluation | None:
        model = await self.session.get(JobFilterEvaluationModel, job_id)
        return self._to_evaluation(model) if model is not None else None

    async def get_override(self, job_id: UUID) -> JobDecisionOverride | None:
        model = await self.session.get(JobDecisionOverrideModel, job_id)
        return self._to_override(model) if model is not None else None

    async def get_overrides_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobDecisionOverride]:
        if not job_ids:
            return {}
        rows = (
            await self.session.execute(
                select(JobDecisionOverrideModel).where(
                    JobDecisionOverrideModel.job_id.in_(job_ids)
                )
            )
        ).scalars().all()
        return {m.job_id: self._to_override(m) for m in rows}

    async def upsert_override(
        self, override: JobDecisionOverride
    ) -> JobDecisionOverride:
        stmt = (
            pg_insert(JobDecisionOverrideModel)
            .values(
                job_id=override.job_id,
                user_id=override.user_id,
                decision=override.decision.value,
                note=override.note,
                created_at=override.created_at,
                updated_at=override.updated_at,
            )
            .on_conflict_do_update(
                index_elements=[JobDecisionOverrideModel.job_id],
                set_={
                    "user_id": override.user_id,
                    "decision": override.decision.value,
                    "note": override.note,
                    "updated_at": override.updated_at,
                },
            )
        )
        await self.session.execute(stmt)
        await self.session.flush()
        return override

    async def delete_override(self, job_id: UUID) -> bool:
        result = await self.session.execute(
            delete(JobDecisionOverrideModel).where(JobDecisionOverrideModel.job_id == job_id)
        )
        return (result.rowcount or 0) > 0  # type: ignore[attr-defined]
