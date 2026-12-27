import asyncio
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta
import logging
from typing import Any
from uuid import UUID

import pycountry

from app.config import Settings
from app.modules.applications.domain.repository.application_repository import (
    ApplicationRepository,
)
from app.modules.filtering.domain.entities.filter_entity import (
    AIEvaluationBatchLog,
    FilterProfile,
    JobAIEvaluation,
    JobFilterEvaluation,
    RuleOutcome,
    UnknownVisaPolicy,
)
from app.modules.filtering.domain.repository.filter_repository import FilterRepository
from app.modules.filtering.domain.rules.base import JobView
from app.modules.filtering.domain.rules.engine import RULES_VERSION, evaluate_job
from app.modules.filtering.domain.services.ai_prompt_builder import (
    AI_PROMPT_VERSION,
    pack_job_batches,
)
from app.modules.filtering.domain.services.LLMInterface import (
    LLMInterface,
    LLMJobEvaluationInput,
    LLMProviderError,
    LLMRateLimitError,
)
from app.modules.filtering.domain.services.queue import FilteringQueue
from app.modules.filtering.domain.taxonomy.loader import load_taxonomy
from app.modules.jobs.domain.entities.job_entity import FilterDecision
from app.modules.jobs.domain.repository.job_repository import JobEvaluationInput, JobRepository
from app.modules.jobs.domain.services.normalization.location import REGION_LABELS
from app.modules.jobs.domain.services.normalization.title import SeniorityLevel
from app.modules.sources.domain.entities.posting_dto import EmploymentType, WorkMode
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import ValidationException
from app.shared.domain.uow import UnitOfWork

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class AIEvaluationRunSummary:
    evaluated_jobs: int
    approved_jobs: int
    rejected_jobs: int
    batches_sent: int
    rate_limited: bool = False
    daily_limit_reached: bool = False
    remaining_pending: int = 0


@dataclass(frozen=True, slots=True)
class AIStatusSummary:
    enabled: bool
    agent_name: str
    model_id: str | None
    batch_size: int
    pending_jobs: int
    batches_used_today: int
    daily_batch_limit: int
    is_running: bool = False
    last_batch_status: str | None = None
    last_batch_error: str | None = None
    last_batch_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class PreviewSampleJob:
    id: UUID
    title: str
    company_name: str | None
    decision: FilterDecision
    rejection_reasons: list[str]
    work_mode: str | None
    countries: list[str]


@dataclass(frozen=True, slots=True)
class PreviewResult:
    evaluated_count: int
    counts: dict[str, int]
    top_rejection_rules: list[dict[str, Any]]
    samples: dict[str, list[PreviewSampleJob]]


def _build_job_view(item: JobEvaluationInput) -> JobView:
    return JobView(
        title=item.job.title,
        title_normalized=item.job.title_normalized,
        seniority=item.job.seniority,
        work_mode=item.job.work_mode,
        employment_type=item.job.employment_type,
        department=item.primary_posting.department,
        description_text=item.primary_posting.description_text,
        locations_parsed=item.primary_posting.locations_parsed,
        location_keys=item.linked_location_keys or item.job.location_keys,
        countries=item.job.countries,
    )


class FilterService:
    def __init__(
        self,
        *,
        filter_repo: FilterRepository,
        job_repo: JobRepository,
        uow: UnitOfWork,
        filtering_queue: FilteringQueue | None = None,
        clock: Clock | None = None,
        llm_provider: LLMInterface | None = None,
        settings: Settings | None = None,
        app_repo: ApplicationRepository | None = None,
    ) -> None:
        self.filter_repo = filter_repo
        self.job_repo = job_repo
        self.uow = uow
        self.filtering_queue = filtering_queue
        self.clock: Clock = clock or SystemClock()
        self.llm_provider = llm_provider
        self.settings = settings
        self.app_repo = app_repo

    async def get_profile(self, user_id: UUID) -> FilterProfile:
        profile = await self.filter_repo.get_or_create_profile(user_id)
        await self.uow.commit()
        return profile

    async def update_profile(
        self,
        user_id: UUID,
        *,
        home_country_code: str,
        target_role_families: list[str],
        include_title_keywords: list[str],
        exclude_title_keywords: list[str],
        excluded_seniority: list[str],
        years_of_experience: int,
        experience_tolerance_years: int,
        known_skills: list[str],
        known_languages: list[str],
        accepted_work_modes: list[str],
        relocation_regions: list[str],
        excluded_employment_types: list[str],
        unknown_visa_policy: UnknownVisaPolicy,
        respect_remote_scope: bool,
        candidate_summary: str | None = None,
    ) -> FilterProfile:
        cc = home_country_code.strip().upper()
        if pycountry.countries.get(alpha_2=cc) is None:
            raise ValidationException(
                f"Unknown ISO country code '{home_country_code}'."
            )

        current = await self.filter_repo.get_or_create_profile(user_id)
        now = self.clock.now()
        current.home_country_code = cc
        current.target_role_families = [s.strip().lower() for s in target_role_families if s.strip()]
        current.include_title_keywords = [s.strip() for s in include_title_keywords if s.strip()]
        current.exclude_title_keywords = [s.strip() for s in exclude_title_keywords if s.strip()]
        current.excluded_seniority = [s.strip().lower() for s in excluded_seniority if s.strip()]
        current.years_of_experience = years_of_experience
        current.experience_tolerance_years = experience_tolerance_years
        current.known_skills = [s.strip().lower() for s in known_skills if s.strip()]
        current.known_languages = [s.strip().lower() for s in known_languages if s.strip()]
        current.accepted_work_modes = [s.strip().lower() for s in accepted_work_modes if s.strip()]
        current.relocation_regions = [s.strip().upper() for s in relocation_regions if s.strip()]
        current.excluded_employment_types = [
            s.strip().lower() for s in excluded_employment_types if s.strip()
        ]
        current.unknown_visa_policy = unknown_visa_policy
        current.respect_remote_scope = respect_remote_scope
        current.candidate_summary = (
            candidate_summary.strip()
            if candidate_summary and candidate_summary.strip()
            else None
        )
        current.version += 1
        current.updated_at = now

        saved = await self.filter_repo.update_profile(current)
        await self.uow.commit()

        if self.filtering_queue is not None:
            await self.filtering_queue.enqueue_reevaluate_all(user_id)
        return saved

    async def enqueue_reevaluate_all(self, user_id: UUID) -> bool:
        if self.filtering_queue is None:
            return False
        return await self.filtering_queue.enqueue_reevaluate_all(user_id)

    async def enqueue_ai_evaluate_pending(self, user_id: UUID) -> bool:
        if self.filtering_queue is None:
            return False
        return await self.filtering_queue.enqueue_ai_evaluate_pending(user_id)

    async def get_ai_status(self, user_id: UUID) -> AIStatusSummary:
        profile = await self.filter_repo.get_or_create_profile(user_id)
        await self.uow.commit()

        settings = self.settings
        enabled = bool(settings.is_llm_configured) if settings is not None else False
        agent_name = (settings.llm_agent_name if settings is not None else "Fitpathy") or "Fitpathy"
        model_id = settings.llm_generation_model_id if settings is not None and enabled else None
        batch_size = settings.llm_jobs_batch_size if settings is not None else 10
        daily_limit = settings.llm_max_requests_per_day if settings is not None else 400

        pending = await self.job_repo.count_ai_pending_open_jobs(
            user_id=user_id,
            profile_version=profile.version,
            prompt_version=AI_PROMPT_VERSION,
        )
        since_24h = self.clock.now() - timedelta(hours=24)
        used_today = await self.filter_repo.count_ai_batches_since(since_24h)
        is_running = await self.filter_repo.is_ai_evaluation_active(user_id)
        latest_batch = await self.filter_repo.get_latest_ai_batch(user_id)
        return AIStatusSummary(
            enabled=enabled,
            agent_name=agent_name,
            model_id=model_id,
            batch_size=batch_size,
            pending_jobs=pending,
            batches_used_today=used_today,
            daily_batch_limit=daily_limit,
            is_running=is_running,
            last_batch_status=latest_batch.status if latest_batch is not None else None,
            last_batch_error=latest_batch.error_message if latest_batch is not None else None,
            last_batch_at=latest_batch.created_at if latest_batch is not None else None,
        )

    def get_options(self) -> dict[str, Any]:
        taxonomy = load_taxonomy()
        countries = sorted(
            [
                {"code": str(c.alpha_2), "name": str(getattr(c, "common_name", c.name))}
                for c in pycountry.countries
            ],
            key=lambda item: item["name"],
        )
        return {
            "role_families": [
                {"id": r.id, "label": r.label} for r in taxonomy.role_families
            ],
            "skills": [
                {
                    "id": s.id,
                    "label": s.label,
                    "category": s.category,
                    "implies": list(s.implies),
                }
                for s in taxonomy.skills
            ],
            "spoken_languages": [
                {"id": lang.id, "label": lang.label} for lang in taxonomy.spoken_languages
            ],
            "countries": countries,
            "relocation_regions": [
                {"code": code, "label": label} for code, label in REGION_LABELS.items()
            ],
            "seniority_levels": [
                {"id": level.value, "label": level.value.replace("_", " ").title()}
                for level in SeniorityLevel
            ],
            "work_modes": [
                {"id": mode.value, "label": mode.value.title()} for mode in WorkMode
            ],
            "employment_types": [
                {"id": et.value, "label": et.value.replace("_", " ").title()}
                for et in EmploymentType
            ],
            "unknown_visa_policies": [
                {"id": UnknownVisaPolicy.NEEDS_REVIEW.value, "label": "Mark as Needs Review (for AI later)"},
                {"id": UnknownVisaPolicy.REJECT.value, "label": "Reject automatically"},
            ],
        }

    async def preview_profile(
        self,
        user_id: UUID,
        draft: FilterProfile,
        *,
        limit: int = 500,
    ) -> PreviewResult:
        _ = user_id
        taxonomy = load_taxonomy()
        open_ids = await self.job_repo.list_open_job_ids(limit=limit, offset=0)
        inputs = await self.job_repo.get_evaluation_inputs(open_ids)

        counts: dict[str, int] = {
            FilterDecision.RELEVANT.value: 0,
            FilterDecision.NEEDS_REVIEW.value: 0,
            FilterDecision.REJECTED.value: 0,
        }
        rejection_counter: Counter[str] = Counter()
        samples: dict[str, list[PreviewSampleJob]] = {
            FilterDecision.RELEVANT.value: [],
            FilterDecision.NEEDS_REVIEW.value: [],
            FilterDecision.REJECTED.value: [],
        }

        for item in inputs:
            view = _build_job_view(item)
            outcome = evaluate_job(
                job=view,
                profile=draft,
                description_html=item.primary_posting.description_html,
                taxonomy=taxonomy,
            )
            dec_key = outcome.decision.value
            counts[dec_key] = counts.get(dec_key, 0) + 1

            rej_reasons: list[str] = []
            for r in outcome.rule_results:
                if r.outcome == RuleOutcome.REJECT:
                    rejection_counter[r.rule] += 1
                    rej_reasons.append(f"{r.rule}: {r.message}")

            bucket = samples[dec_key]
            if len(bucket) < 5:
                bucket.append(
                    PreviewSampleJob(
                        id=item.job.id,
                        title=item.job.title,
                        company_name=item.company_name,
                        decision=outcome.decision,
                        rejection_reasons=rej_reasons,
                        work_mode=item.job.work_mode,
                        countries=item.job.countries,
                    )
                )

        top_rules = [
            {"rule": rule, "count": cnt} for rule, cnt in rejection_counter.most_common(10)
        ]
        return PreviewResult(
            evaluated_count=len(inputs),
            counts=counts,
            top_rejection_rules=top_rules,
            samples=samples,
        )

    async def evaluate_jobs_for_profile(
        self,
        profile: FilterProfile,
        job_ids: list[UUID],
    ) -> int:
        if not job_ids:
            return 0
        taxonomy = load_taxonomy()
        inputs = await self.job_repo.get_evaluation_inputs(job_ids)
        if not inputs:
            return 0

        job_ids_loaded = [i.job.id for i in inputs]
        overrides = await self.filter_repo.get_overrides_for_jobs(job_ids_loaded)
        ai_evals = await self.filter_repo.get_ai_evaluations_for_jobs(job_ids_loaded)
        now = self.clock.now()

        for item in inputs:
            view = _build_job_view(item)
            outcome = evaluate_job(
                job=view,
                profile=profile,
                description_html=item.primary_posting.description_html,
                taxonomy=taxonomy,
            )
            evaluation = JobFilterEvaluation(
                job_id=item.job.id,
                user_id=profile.user_id,
                decision=outcome.decision,
                rule_results=outcome.rule_results,
                extracted_facts=outcome.extracted_facts.to_dict(),
                profile_version=profile.version,
                rules_version=outcome.rules_version,
                evaluated_at=now,
            )
            await self.filter_repo.upsert_evaluation(evaluation)

            # Precedence: Manual override > Stage-1 REJECTED hard gate > Fresh Fitpathy AI > Stage-1 decision
            override = overrides.get(item.job.id)
            if override is not None:
                effective_decision = override.decision
            elif outcome.decision == FilterDecision.REJECTED:
                effective_decision = FilterDecision.REJECTED
            else:
                ai_eval = ai_evals.get(item.job.id)
                if (
                    ai_eval is not None
                    and ai_eval.profile_version == profile.version
                    and ai_eval.prompt_version == AI_PROMPT_VERSION
                    and ai_eval.content_hash == item.primary_posting.content_hash
                ):
                    effective_decision = ai_eval.decision
                else:
                    effective_decision = outcome.decision

            await self.job_repo.update_job_filter_decision(item.job.id, effective_decision)

        await self.uow.commit()
        return len(inputs)

    async def reevaluate_all_for_user(
        self, user_id: UUID, *, batch_size: int = 200
    ) -> int:
        profile = await self.filter_repo.get_or_create_profile(user_id)
        await self.uow.commit()

        total_evaluated = 0
        offset = 0
        while True:
            batch_ids = await self.job_repo.list_open_job_ids(
                limit=batch_size, offset=offset
            )
            if not batch_ids:
                break
            total_evaluated += await self.evaluate_jobs_for_profile(profile, batch_ids)
            if len(batch_ids) < batch_size:
                break
            offset += batch_size
        return total_evaluated

    async def sweep_stale_evaluations(self, *, batch_size: int = 200) -> int:
        profiles = await self.filter_repo.list_all_profiles()
        total = 0
        for profile in profiles:
            stale_ids = await self.job_repo.list_stale_open_job_ids(
                user_id=profile.user_id,
                profile_version=profile.version,
                rules_version=RULES_VERSION,
                limit=batch_size,
            )
            if stale_ids:
                total += await self.evaluate_jobs_for_profile(profile, stale_ids)
        return total

    async def evaluate_ai_pending_for_user(
        self,
        user_id: UUID,
        *,
        max_batches: int | None = None,
    ) -> AIEvaluationRunSummary:
        if self.llm_provider is None:
            return AIEvaluationRunSummary(
                evaluated_jobs=0,
                approved_jobs=0,
                rejected_jobs=0,
                batches_sent=0,
            )

        settings = self.settings
        agent_name = (settings.llm_agent_name if settings is not None else "Fitpathy") or "Fitpathy"
        batch_size = settings.llm_jobs_batch_size if settings is not None else 10
        input_tokens_per_job = settings.llm_input_tokens_per_job if settings is not None else 700
        max_input_tokens_cap = settings.llm_max_input_tokens_cap if settings is not None else 16000
        approval_min_match_pct = settings.llm_approval_min_match_pct if settings is not None else 60
        run_batch_cap = (
            max_batches
            if max_batches is not None
            else (settings.llm_max_batches_per_run if settings is not None else 5)
        )
        min_sleep_seconds = (
            settings.llm_min_seconds_between_requests if settings is not None else 4.5
        )
        daily_limit = settings.llm_max_requests_per_day if settings is not None else 400
        model_id = (
            settings.llm_generation_model_id
            if settings is not None
            else getattr(self.llm_provider, "generation_model_id", "unknown")
        )

        profile = await self.filter_repo.get_or_create_profile(user_id)
        await self.uow.commit()

        used_today = await self.filter_repo.count_ai_batches_since(
            self.clock.now() - timedelta(hours=24)
        )
        remaining_daily = max(0, daily_limit - used_today)
        if remaining_daily <= 0:
            logger.info(
                "Fitpathy daily request limit reached (%d/%d); skipping run.",
                used_today,
                daily_limit,
            )
            return AIEvaluationRunSummary(
                evaluated_jobs=0,
                approved_jobs=0,
                rejected_jobs=0,
                batches_sent=0,
                daily_limit_reached=True,
            )

        allowed_batches = min(max(1, run_batch_cap), remaining_daily)
        candidate_job_ids = await self.job_repo.list_ai_pending_open_job_ids(
            user_id=user_id,
            profile_version=profile.version,
            prompt_version=AI_PROMPT_VERSION,
            limit=allowed_batches * batch_size,
        )
        if not candidate_job_ids:
            return AIEvaluationRunSummary(
                evaluated_jobs=0,
                approved_jobs=0,
                rejected_jobs=0,
                batches_sent=0,
            )

        inputs = await self.job_repo.get_evaluation_inputs(candidate_job_ids)
        if not inputs:
            return AIEvaluationRunSummary(
                evaluated_jobs=0,
                approved_jobs=0,
                rejected_jobs=0,
                batches_sent=0,
            )

        inputs_by_id = {item.job.id: item for item in inputs}
        stage1_map = await self.filter_repo.get_evaluations_for_jobs(list(inputs_by_id.keys()))

        llm_items: list[LLMJobEvaluationInput] = []
        for jid in candidate_job_ids:
            item = inputs_by_id.get(jid)
            stage1 = stage1_map.get(jid)
            if item is None or stage1 is None:
                continue
            # Hard gate guard: never send Stage-1 REJECTED jobs to AI
            if stage1.decision not in {FilterDecision.NEEDS_REVIEW, FilterDecision.RELEVANT}:
                continue
            llm_items.append(
                LLMJobEvaluationInput(
                    job_input=item,
                    stage1_decision=stage1.decision,
                    rule_results=stage1.rule_results,
                    extracted_facts=stage1.extracted_facts,
                )
            )

        if not llm_items:
            return AIEvaluationRunSummary(
                evaluated_jobs=0,
                approved_jobs=0,
                rejected_jobs=0,
                batches_sent=0,
            )

        base_cv_yaml: str | None = None
        if self.app_repo is not None:
            app_settings = await self.app_repo.get_or_create_settings(user_id)
            base_cv_yaml = app_settings.base_cv_yaml

        packed_batches = pack_job_batches(
            jobs=llm_items,
            candidate_profile=profile,
            base_cv_yaml=base_cv_yaml,
            batch_size=batch_size,
            input_tokens_per_job=input_tokens_per_job,
            max_input_tokens_cap=max_input_tokens_cap,
            agent_name=agent_name,
            approval_min_match_pct=approval_min_match_pct,
        )[:allowed_batches]

        total_evaluated = 0
        total_approved = 0
        total_rejected = 0
        batches_sent = 0
        rate_limited = False

        for batch_idx, batch in enumerate(packed_batches):
            if batch_idx > 0 and min_sleep_seconds > 0:
                await asyncio.sleep(min_sleep_seconds)

            batch_now = self.clock.now()
            try:
                result = await self.llm_provider.evaluate_batch(
                    jobs=batch,
                    candidate_profile=profile,
                    base_cv_yaml=base_cv_yaml,
                )
            except LLMRateLimitError as exc:
                logger.warning("Fitpathy hit Gemini rate limit; stopping run cleanly: %s", exc)
                await self.filter_repo.record_ai_batch(
                    AIEvaluationBatchLog(
                        user_id=user_id,
                        agent_name=agent_name,
                        model_id=model_id,
                        jobs_count=len(batch),
                        status="rate_limited",
                        error_message=str(exc)[:1000],
                        created_at=batch_now,
                    )
                )
                await self.uow.commit()
                rate_limited = True
                break
            except LLMProviderError as exc:
                logger.warning("Fitpathy batch failed: %s", exc)
                await self.filter_repo.record_ai_batch(
                    AIEvaluationBatchLog(
                        user_id=user_id,
                        agent_name=agent_name,
                        model_id=model_id,
                        jobs_count=len(batch),
                        status="failed",
                        error_message=str(exc)[:1000],
                        created_at=batch_now,
                    )
                )
                await self.uow.commit()
                if exc.fatal:
                    break
                continue

            batches_sent += 1
            batch_job_ids = [item.job_input.job.id for item in batch]
            # Re-check manual overrides right before committing so human decisions always win
            current_overrides = await self.filter_repo.get_overrides_for_jobs(batch_job_ids)
            batch_by_id = {item.job_input.job.id: item for item in batch}

            ai_eval_rows: list[JobAIEvaluation] = []
            for jid, verdict in result.verdicts.items():
                src_item = batch_by_id.get(jid)
                if src_item is None:
                    continue
                ai_eval_rows.append(
                    JobAIEvaluation(
                        job_id=jid,
                        user_id=user_id,
                        agent_name=agent_name,
                        model_id=result.model_id,
                        prompt_version=result.prompt_version,
                        stage1_decision=src_item.stage1_decision,
                        decision=verdict.decision,
                        match_percentage=verdict.match_percentage,
                        reason=verdict.reason,
                        strengths=verdict.strengths,
                        concerns=verdict.concerns,
                        profile_version=profile.version,
                        content_hash=src_item.job_input.primary_posting.content_hash,
                        evaluated_at=batch_now,
                    )
                )

            await self.filter_repo.upsert_ai_evaluations(ai_eval_rows)

            for ev in ai_eval_rows:
                total_evaluated += 1
                if ev.decision == FilterDecision.APPROVED_BY_FITPATHY:
                    total_approved += 1
                else:
                    total_rejected += 1

                if ev.job_id not in current_overrides:
                    await self.job_repo.update_job_filter_decision(ev.job_id, ev.decision)

            await self.filter_repo.record_ai_batch(
                AIEvaluationBatchLog(
                    user_id=user_id,
                    agent_name=agent_name,
                    model_id=result.model_id,
                    jobs_count=len(batch),
                    status="succeeded",
                    input_tokens=result.input_tokens,
                    output_tokens=result.output_tokens,
                    created_at=batch_now,
                )
            )
            await self.uow.commit()

        remaining_pending = await self.job_repo.count_ai_pending_open_jobs(
            user_id=user_id,
            profile_version=profile.version,
            prompt_version=AI_PROMPT_VERSION,
        )
        return AIEvaluationRunSummary(
            evaluated_jobs=total_evaluated,
            approved_jobs=total_approved,
            rejected_jobs=total_rejected,
            batches_sent=batches_sent,
            rate_limited=rate_limited,
            daily_limit_reached=False,
            remaining_pending=remaining_pending,
        )
