from collections import Counter
from dataclasses import dataclass
from typing import Any
from uuid import UUID

import pycountry

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    JobFilterEvaluation,
    RuleOutcome,
    UnknownVisaPolicy,
)
from app.modules.filtering.domain.repository.filter_repository import FilterRepository
from app.modules.filtering.domain.rules.base import JobView
from app.modules.filtering.domain.rules.engine import RULES_VERSION, evaluate_job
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
    ) -> None:
        self.filter_repo = filter_repo
        self.job_repo = job_repo
        self.uow = uow
        self.filtering_queue = filtering_queue
        self.clock: Clock = clock or SystemClock()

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

        overrides = await self.filter_repo.get_overrides_for_jobs([i.job.id for i in inputs])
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

            # Manual override always wins for canonical job's effective filter_decision
            override = overrides.get(item.job.id)
            effective_decision = override.decision if override is not None else outcome.decision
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
