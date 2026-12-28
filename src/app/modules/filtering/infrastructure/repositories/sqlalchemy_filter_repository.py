from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.filtering.domain.entities.filter_entity import (
    AIEvaluationBatchLog,
    AIModelDataClass,
    FilterProfile,
    JobAIEvaluation,
    JobDecisionOverride,
    JobFilterEvaluation,
    RuleResult,
    UnknownVisaPolicy,
)
from app.modules.filtering.domain.enums.AIProvider import AIProvider
from app.modules.filtering.infrastructure.models.filter_model import (
    AIEvaluationBatchModel,
    AIModel,
    FilterProfileModel,
    JobAIEvaluationModel,
    JobDecisionOverrideModel,
    JobFilterEvaluationModel,
)
from app.modules.jobs.domain.entities.job_entity import FilterDecision
from app.shared.domain.exceptions import DuplicateException, NotFoundException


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
            candidate_summary=m.candidate_summary,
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

    @staticmethod
    def _to_ai_evaluation(
        m: JobAIEvaluationModel,
        *,
        agent_name: str | None = None,
        model_name: str | None = None,
    ) -> JobAIEvaluation:
        return JobAIEvaluation(
            job_id=m.job_id,
            user_id=m.user_id,
            model_id=m.model_id,
            prompt_version=m.prompt_version,
            stage1_decision=FilterDecision(m.stage1_decision),
            decision=FilterDecision(m.decision),
            match_percentage=m.match_percentage,
            reason=m.reason,
            strengths=list(m.strengths or []),
            concerns=list(m.concerns or []),
            profile_version=m.profile_version,
            content_hash=m.content_hash,
            evaluated_at=m.evaluated_at,
            agent_name=agent_name or "Fitpathy",
            model_name=model_name or "",
        )

    @staticmethod
    def _to_ai_model(m: AIModel) -> AIModelDataClass:
        return AIModelDataClass(
            id=m.id,
            user_id=m.user_id,
            agent_name=m.agent_name,
            provider=AIProvider(m.provider),
            model_id=m.model_id,
            priority=m.priority,
            enabled=m.enabled,
            encrypted_api_key=m.encrypted_api_key,
            jobs_batch_size=m.jobs_batch_size,
            input_tokens_per_job=m.input_tokens_per_job,
            output_tokens_per_job=m.output_tokens_per_job,
            max_input_tokens=m.max_input_tokens,
            max_output_tokens=m.max_output_tokens,
            temperature=m.temperature,
            approval_min_match_pct=m.approval_min_match_pct,
            max_batches_per_run=m.max_batches_per_run,
            min_seconds_between_requests=m.min_seconds_between_requests,
            max_requests_per_day=m.max_requests_per_day,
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
                candidate_summary=defaults.candidate_summary,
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
        model.candidate_summary = profile.candidate_summary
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

    async def get_evaluations_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobFilterEvaluation]:
        if not job_ids:
            return {}
        rows = (
            await self.session.execute(
                select(JobFilterEvaluationModel).where(
                    JobFilterEvaluationModel.job_id.in_(job_ids)
                )
            )
        ).scalars().all()
        return {m.job_id: self._to_evaluation(m) for m in rows}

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

    async def upsert_ai_evaluations(self, evaluations: list[JobAIEvaluation]) -> None:
        if not evaluations:
            return
        for ev in evaluations:
            stmt = (
                pg_insert(JobAIEvaluationModel)
                .values(
                    job_id=ev.job_id,
                    user_id=ev.user_id,
                    model_id=ev.model_id,
                    prompt_version=ev.prompt_version,
                    stage1_decision=ev.stage1_decision.value,
                    decision=ev.decision.value,
                    match_percentage=ev.match_percentage,
                    reason=ev.reason,
                    strengths=list(ev.strengths),
                    concerns=list(ev.concerns),
                    profile_version=ev.profile_version,
                    content_hash=ev.content_hash,
                    evaluated_at=ev.evaluated_at,
                )
                .on_conflict_do_update(
                    index_elements=[JobAIEvaluationModel.job_id],
                    set_={
                        "user_id": ev.user_id,
                        "model_id": ev.model_id,
                        "prompt_version": ev.prompt_version,
                        "stage1_decision": ev.stage1_decision.value,
                        "decision": ev.decision.value,
                        "match_percentage": ev.match_percentage,
                        "reason": ev.reason,
                        "strengths": list(ev.strengths),
                        "concerns": list(ev.concerns),
                        "profile_version": ev.profile_version,
                        "content_hash": ev.content_hash,
                        "evaluated_at": ev.evaluated_at,
                    },
                )
            )
            await self.session.execute(stmt)
        await self.session.flush()

    async def get_ai_evaluation(self, job_id: UUID) -> JobAIEvaluation | None:
        stmt = (
            select(JobAIEvaluationModel, AIModel.agent_name, AIModel.model_id)
            .outerjoin(AIModel, JobAIEvaluationModel.model_id == AIModel.id)
            .where(JobAIEvaluationModel.job_id == job_id)
        )
        row = (await self.session.execute(stmt)).one_or_none()
        if row is None:
            return None
        ev_model, agent_name, model_name = row
        return self._to_ai_evaluation(
            ev_model, agent_name=agent_name, model_name=model_name
        )

    async def get_ai_evaluations_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobAIEvaluation]:
        if not job_ids:
            return {}
        stmt = (
            select(JobAIEvaluationModel, AIModel.agent_name, AIModel.model_id)
            .outerjoin(AIModel, JobAIEvaluationModel.model_id == AIModel.id)
            .where(JobAIEvaluationModel.job_id.in_(job_ids))
        )
        rows = (await self.session.execute(stmt)).all()
        return {
            ev_model.job_id: self._to_ai_evaluation(
                ev_model, agent_name=agent_name, model_name=model_name
            )
            for ev_model, agent_name, model_name in rows
        }

    async def record_ai_batch(self, log: AIEvaluationBatchLog) -> None:
        model = AIEvaluationBatchModel(
            id=log.id,
            user_id=log.user_id,
            model_id=log.model_id,
            jobs_count=log.jobs_count,
            status=log.status,
            input_tokens=log.input_tokens,
            output_tokens=log.output_tokens,
            error_message=log.error_message,
            created_at=log.created_at,
        )
        self.session.add(model)
        await self.session.flush()

    async def count_ai_batches_since(
        self, since: datetime, user_id: UUID, model_id: UUID
    ) -> int:
        count = (
            await self.session.execute(
                select(func.count())
                .select_from(AIEvaluationBatchModel)
                .where(
                    AIEvaluationBatchModel.created_at >= since,
                    AIEvaluationBatchModel.user_id == user_id,
                    AIEvaluationBatchModel.model_id == model_id,
                )
            )
        ).scalar_one()
        return int(count)

    async def count_ai_batches_by_model_since(
        self, user_id: UUID, since: datetime
    ) -> dict[UUID, int]:
        rows = (
            await self.session.execute(
                select(AIEvaluationBatchModel.model_id, func.count())
                .where(
                    AIEvaluationBatchModel.user_id == user_id,
                    AIEvaluationBatchModel.created_at >= since,
                )
                .group_by(AIEvaluationBatchModel.model_id)
            )
        ).all()
        return {model_id: int(cnt) for model_id, cnt in rows}

    async def get_latest_ai_batch(self, user_id: UUID) -> AIEvaluationBatchLog | None:
        stmt = (
            select(AIEvaluationBatchModel)
            .where(AIEvaluationBatchModel.user_id == user_id)
            .order_by(AIEvaluationBatchModel.created_at.desc())
            .limit(1)
        )
        m = (await self.session.execute(stmt)).scalar_one_or_none()
        if m is None:
            return None
        return AIEvaluationBatchLog(
            id=m.id,
            user_id=m.user_id,
            model_id=m.model_id,
            jobs_count=m.jobs_count,
            status=m.status,
            input_tokens=m.input_tokens,
            output_tokens=m.output_tokens,
            error_message=m.error_message,
            created_at=m.created_at,
        )

    async def is_ai_evaluation_active(self, user_id: UUID) -> bool:
        """Check whether a Fitpathy AI worker task is currently queued ('todo') or running ('doing')."""
        try:
            async with self.session.begin_nested():
                res = await self.session.execute(
                    text(
                        """
                        SELECT EXISTS (
                            SELECT 1
                            FROM procrastinate_jobs
                            WHERE status IN ('todo', 'doing')
                              AND (
                                (task_name = 'filtering:evaluate_ai_pending' AND args->>'user_id' = :uid)
                                OR task_name = 'filtering:sweep_ai_evaluations'
                              )
                        )
                        """
                    ),
                    {"uid": str(user_id)},
                )
                return bool(res.scalar())
        except SQLAlchemyError:
            return False

    async def get_ai_model(
        self,
        user_id: UUID,
        since: datetime,
        *,
        exclude_model_ids: set[UUID] | None = None,
    ) -> AIModelDataClass | None:
        used_subq = (
            select(func.count(AIEvaluationBatchModel.id))
            .where(
                AIEvaluationBatchModel.user_id == AIModel.user_id,
                AIEvaluationBatchModel.model_id == AIModel.id,
                AIEvaluationBatchModel.created_at >= since,
            )
            .correlate(AIModel)
            .scalar_subquery()
        )
        stmt = (
            select(AIModel)
            .where(
                AIModel.user_id == user_id,
                AIModel.enabled.is_(True),
                AIModel.max_requests_per_day > used_subq,
            )
            .order_by(AIModel.priority.asc(), AIModel.id.asc())
            .limit(1)
        )
        if exclude_model_ids:
            stmt = stmt.where(AIModel.id.not_in(exclude_model_ids))

        model = (await self.session.execute(stmt)).scalar_one_or_none()
        return self._to_ai_model(model) if model is not None else None

    async def list_ai_models(self, user_id: UUID) -> list[AIModelDataClass]:
        stmt = (
            select(AIModel)
            .where(AIModel.user_id == user_id)
            .order_by(AIModel.priority.asc(), AIModel.created_at.asc(), AIModel.id.asc())
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return [self._to_ai_model(m) for m in rows]

    async def get_ai_model_by_id(
        self, user_id: UUID, model_id: UUID
    ) -> AIModelDataClass | None:
        stmt = select(AIModel).where(
            AIModel.id == model_id,
            AIModel.user_id == user_id,
        )
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        return self._to_ai_model(model) if model is not None else None

    async def create_ai_model(self, ai_model: AIModelDataClass) -> AIModelDataClass:
        model = AIModel(
            id=ai_model.id,
            user_id=ai_model.user_id,
            agent_name=ai_model.agent_name,
            provider=ai_model.provider,
            model_id=ai_model.model_id,
            priority=ai_model.priority,
            enabled=ai_model.enabled,
            encrypted_api_key=ai_model.encrypted_api_key,
            jobs_batch_size=ai_model.jobs_batch_size,
            input_tokens_per_job=ai_model.input_tokens_per_job,
            output_tokens_per_job=ai_model.output_tokens_per_job,
            max_input_tokens=ai_model.max_input_tokens,
            max_output_tokens=ai_model.max_output_tokens,
            temperature=ai_model.temperature,
            approval_min_match_pct=ai_model.approval_min_match_pct,
            max_batches_per_run=ai_model.max_batches_per_run,
            min_seconds_between_requests=ai_model.min_seconds_between_requests,
            max_requests_per_day=ai_model.max_requests_per_day,
            created_at=ai_model.created_at,
            updated_at=ai_model.updated_at,
        )
        self.session.add(model)
        try:
            async with self.session.begin_nested():
                await self.session.flush()
        except IntegrityError as exc:
            raise DuplicateException(
                "AI model priority",
                f"{ai_model.agent_name} priority {ai_model.priority}",
            ) from exc
        return self._to_ai_model(model)

    async def update_ai_model(self, ai_model: AIModelDataClass) -> AIModelDataClass:
        stmt = select(AIModel).where(
            AIModel.id == ai_model.id,
            AIModel.user_id == ai_model.user_id,
        )
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        if model is None:
            raise NotFoundException("AI model", ai_model.id)

        model.agent_name = ai_model.agent_name
        model.provider = ai_model.provider
        model.model_id = ai_model.model_id
        model.priority = ai_model.priority
        model.enabled = ai_model.enabled
        model.encrypted_api_key = ai_model.encrypted_api_key
        model.jobs_batch_size = ai_model.jobs_batch_size
        model.input_tokens_per_job = ai_model.input_tokens_per_job
        model.output_tokens_per_job = ai_model.output_tokens_per_job
        model.max_input_tokens = ai_model.max_input_tokens
        model.max_output_tokens = ai_model.max_output_tokens
        model.temperature = ai_model.temperature
        model.approval_min_match_pct = ai_model.approval_min_match_pct
        model.max_batches_per_run = ai_model.max_batches_per_run
        model.min_seconds_between_requests = ai_model.min_seconds_between_requests
        model.max_requests_per_day = ai_model.max_requests_per_day
        model.updated_at = ai_model.updated_at

        try:
            async with self.session.begin_nested():
                await self.session.flush()
        except IntegrityError as exc:
            raise DuplicateException(
                "AI model priority",
                f"{ai_model.agent_name} priority {ai_model.priority}",
            ) from exc
        return self._to_ai_model(model)

    async def delete_ai_model(self, user_id: UUID, model_id: UUID) -> bool:
        result = await self.session.execute(
            delete(AIModel).where(
                AIModel.id == model_id,
                AIModel.user_id == user_id,
            )
        )
        return (result.rowcount or 0) > 0  # type: ignore[attr-defined]
