from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status

from app.dependencies import get_current_user
from app.modules.filtering.api.schemas.filter_schemas import (
    JobAIEvaluationResponse,
    RejectionRuleCount,
    RuleResultResponse,
)
from app.modules.filtering.domain.entities.filter_entity import JobAIEvaluation
from app.modules.jobs.api.schemas.job_schemas import (
    BulkOverrideResponse,
    BulkSetOverrideRequest,
    DeleteRejectedJobsResponse,
    JobDetailResponse,
    JobStatsResponse,
    JobSummaryResponse,
    LinkedPostingResponse,
    OverrideResponse,
    SetOverrideRequest,
    UnmergeResponse,
)
from app.modules.jobs.application.dependencies.application_dependencies import (
    get_job_service,
)
from app.modules.jobs.application.use_cases.job_use_cases import JobService
from app.modules.jobs.domain.entities.job_entity import FilterDecision, JobStatus
from app.modules.jobs.domain.repository.job_repository import JobListFilters
from app.shared.domain.current_user import CurrentUser
from app.shared.domain.pagination import Page, PageParams

jobs_router = APIRouter(
    prefix="/jobs",
    tags=["jobs"],
    dependencies=[Depends(get_current_user)],
)


def _to_ai_eval_response(
    ev: JobAIEvaluation | None,
) -> JobAIEvaluationResponse | None:
    if ev is None:
        return None
    return JobAIEvaluationResponse(
        agent_name=ev.agent_name,
        model_id=ev.model_name or str(ev.model_id),
        prompt_version=ev.prompt_version,
        stage1_decision=ev.stage1_decision,
        decision=ev.decision,
        match_percentage=ev.match_percentage,
        reason=ev.reason,
        strengths=ev.strengths,
        concerns=ev.concerns,
        evaluated_at=ev.evaluated_at,
    )


@jobs_router.get(
    "/stats",
    response_model=JobStatsResponse,
)
async def get_job_stats(
    service: Annotated[JobService, Depends(get_job_service)],
) -> JobStatsResponse:
    stats = await service.get_stats()
    return JobStatsResponse(
        total_open=stats.total_open,
        total_closed=stats.total_closed,
        by_decision=stats.by_decision,
        top_rejection_rules=[
            RejectionRuleCount(rule=r["rule"], count=r["count"])
            for r in stats.top_rejection_rules
        ],
        new_today=stats.new_today,
        new_last_7_days=stats.new_last_7_days,
    )


@jobs_router.get(
    "",
    response_model=Page[JobSummaryResponse],
)
async def list_jobs(
    service: Annotated[JobService, Depends(get_job_service)],
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=100)] = 20,
    decision: Annotated[FilterDecision | None, Query()] = None,
    job_status: Annotated[JobStatus | None, Query(alias="status")] = JobStatus.OPEN,
    company_id: Annotated[UUID | None, Query()] = None,
    source_id: Annotated[UUID | None, Query()] = None,
    work_mode: Annotated[str | None, Query()] = None,
    country: Annotated[str | None, Query(min_length=2, max_length=2)] = None,
    q: Annotated[str | None, Query()] = None,
    rejected_by: Annotated[str | None, Query()] = None,
    first_seen_after: Annotated[datetime | None, Query()] = None,
    exclude_applied: Annotated[bool | None, Query()] = None,
    sort: Annotated[Literal["newest", "match", "company", "title"], Query()] = "newest",
) -> Page[JobSummaryResponse]:
    filters = JobListFilters(
        decision=decision,
        status=job_status,
        company_id=company_id,
        source_id=source_id,
        work_mode=work_mode,
        country=country,
        query=q,
        rejected_by=rejected_by,
        first_seen_after=first_seen_after,
        exclude_applied=exclude_applied,
        sort=sort,
    )
    result = await service.list_jobs(filters, PageParams(page=page, size=size))
    items = [
        JobSummaryResponse(
            id=row.job.id,
            company_id=row.job.company_id,
            company_name=row.company_name,
            company_logo_url=row.company_logo_url,
            title=row.job.title,
            seniority=row.job.seniority,
            work_mode=row.job.work_mode,
            employment_type=row.job.employment_type,
            location_keys=row.job.location_keys,
            countries=row.job.countries,
            locations_raw=row.locations_raw,
            status=row.job.status,
            posting_count=row.job.posting_count,
            is_repost=row.job.is_repost,
            filter_decision=row.job.filter_decision,
            has_override=row.has_override,
            override_decision=row.override_decision,
            override_note=row.override_note,
            ai_evaluation=_to_ai_eval_response(row.ai_evaluation),
            application_id=row.application_id,
            application_status=row.application_status,
            apply_url=row.apply_url,
            posting_url=row.posting_url,
            salary_min=row.salary_min,
            salary_max=row.salary_max,
            salary_currency=row.salary_currency,
            salary_interval=row.salary_interval,
            rule_results=[RuleResultResponse.model_validate(r) for r in row.rule_results],
            extracted_facts=row.extracted_facts,
            first_seen_at=row.job.first_seen_at,
            last_seen_at=row.job.last_seen_at,
        )
        for row in result.items
    ]
    return Page(
        items=items,
        total=result.total,
        page=result.page,
        size=result.size,
        pages=result.pages,
    )


@jobs_router.put(
    "/override/bulk",
    response_model=BulkOverrideResponse,
)
async def bulk_set_job_override(
    request: BulkSetOverrideRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[JobService, Depends(get_job_service)],
) -> BulkOverrideResponse:
    updated_count = await service.bulk_set_override(
        user_id=current_user.user_id,
        job_ids=request.job_ids,
        decision=request.decision,
        note=request.note,
    )
    return BulkOverrideResponse(
        updated_count=updated_count,
        decision=request.decision,
    )


@jobs_router.delete(
    "/rejected",
    response_model=DeleteRejectedJobsResponse,
)
async def delete_rejected_jobs(
    service: Annotated[JobService, Depends(get_job_service)],
    job_status: Annotated[JobStatus | None, Query(alias="status")] = None,
) -> DeleteRejectedJobsResponse:
    deleted_jobs, deleted_postings = await service.delete_rejected_jobs(
        status=job_status
    )
    return DeleteRejectedJobsResponse(
        deleted_jobs=deleted_jobs,
        deleted_postings=deleted_postings,
    )


@jobs_router.get(
    "/{job_id}",
    response_model=JobDetailResponse,
)
async def get_job_detail(
    job_id: UUID,
    service: Annotated[JobService, Depends(get_job_service)],
) -> JobDetailResponse:
    detail = await service.get_job_detail(job_id)
    primary = detail.primary_posting
    return JobDetailResponse(
        id=detail.job.id,
        company_id=detail.job.company_id,
        company_name=detail.company_name,
        company_logo_url=detail.company_logo_url,
        company_website_domain=detail.company_website_domain,
        primary_posting_id=detail.job.primary_posting_id,
        title=detail.job.title,
        title_normalized=detail.job.title_normalized,
        seniority=detail.job.seniority,
        work_mode=detail.job.work_mode,
        employment_type=detail.job.employment_type,
        department=primary.department if primary else None,
        location_keys=detail.job.location_keys,
        countries=detail.job.countries,
        locations_raw=primary.locations_raw if primary else [],
        status=detail.job.status,
        posting_count=detail.job.posting_count,
        is_repost=detail.job.is_repost,
        filter_decision=detail.job.filter_decision,
        evaluation_decision=detail.evaluation_decision,
        override_decision=detail.override_decision,
        override_note=detail.override_note,
        ai_evaluation=_to_ai_eval_response(detail.ai_evaluation),
        application_id=detail.application_id,
        application_status=detail.application_status,
        description_html=primary.description_html if primary else None,
        description_text=primary.description_text if primary else "",
        apply_url=primary.apply_url if primary else None,
        posting_url=primary.posting_url if primary else None,
        salary_min=primary.salary_min if primary else None,
        salary_max=primary.salary_max if primary else None,
        salary_currency=primary.salary_currency if primary else None,
        salary_interval=primary.salary_interval if primary else None,
        published_at=primary.published_at if primary else None,
        first_seen_at=detail.job.first_seen_at,
        last_seen_at=detail.job.last_seen_at,
        closed_at=detail.job.closed_at,
        evaluated_at=detail.evaluated_at,
        profile_version=detail.profile_version,
        rules_version=detail.rules_version,
        rule_results=[RuleResultResponse.model_validate(r) for r in detail.rule_results],
        extracted_facts=detail.extracted_facts,
        postings=[
            LinkedPostingResponse(
                id=lp.posting.id,
                source_id=lp.posting.source_id,
                source_display_name=lp.source_display_name,
                source_provider_kind=lp.source_provider_kind,
                external_id=lp.posting.external_id,
                title=lp.posting.title,
                status=lp.posting.status,
                posting_url=lp.posting.posting_url,
                apply_url=lp.posting.apply_url,
                requisition_id=lp.posting.requisition_id,
                department=lp.posting.department,
                locations_raw=lp.posting.locations_raw,
                first_seen_at=lp.posting.first_seen_at,
                last_seen_at=lp.posting.last_seen_at,
                closed_at=lp.posting.closed_at,
            )
            for lp in detail.postings
        ],
    )


@jobs_router.put(
    "/{job_id}/override",
    response_model=OverrideResponse,
)
async def set_job_override(
    job_id: UUID,
    request: SetOverrideRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[JobService, Depends(get_job_service)],
) -> OverrideResponse:
    saved = await service.set_override(
        user_id=current_user.user_id,
        job_id=job_id,
        decision=request.decision,
        note=request.note,
    )
    return OverrideResponse(
        job_id=saved.job_id,
        decision=saved.decision,
        note=saved.note,
        updated_at=saved.updated_at,
    )


@jobs_router.delete(
    "/{job_id}/override",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_job_override(
    job_id: UUID,
    service: Annotated[JobService, Depends(get_job_service)],
) -> Response:
    await service.delete_override(job_id=job_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@jobs_router.post(
    "/{job_id}/postings/{posting_id}/unmerge",
    response_model=UnmergeResponse,
    status_code=status.HTTP_201_CREATED,
)
async def unmerge_job_posting(
    job_id: UUID,
    posting_id: UUID,
    service: Annotated[JobService, Depends(get_job_service)],
) -> UnmergeResponse:
    created = await service.unmerge_posting(job_id=job_id, posting_id=posting_id)
    return UnmergeResponse(
        original_job_id=job_id,
        new_job_id=created.id,
        posting_id=posting_id,
    )
