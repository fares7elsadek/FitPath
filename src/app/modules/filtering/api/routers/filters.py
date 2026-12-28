from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status

from app.dependencies import get_current_user
from app.modules.filtering.api.schemas.filter_schemas import (
    AIModelCreateRequest,
    AIModelListResponse,
    AIModelResponse,
    AIModelUpdateRequest,
    AIStatusResponse,
    FilterOptionsResponse,
    FilterPreviewResponse,
    FilterProfilePayload,
    FilterProfileResponse,
    PreviewSampleJobResponse,
    ReevaluateResponse,
    RejectionRuleCount,
)
from app.modules.filtering.application.dependencies.application_dependencies import (
    get_filter_service,
)
from app.modules.filtering.application.use_cases.filter_use_cases import (
    AIModelWithUsage,
    FilterService,
)
from app.modules.filtering.domain.entities.filter_entity import FilterProfile
from app.shared.domain.current_user import CurrentUser

filters_router = APIRouter(
    prefix="/filters",
    tags=["filters"],
    dependencies=[Depends(get_current_user)],
)


def _to_ai_model_response(item: AIModelWithUsage) -> AIModelResponse:
    m = item.model
    return AIModelResponse(
        id=m.id,
        user_id=m.user_id,
        agent_name=m.agent_name,
        provider=m.provider,
        model_id=m.model_id,
        priority=m.priority,
        enabled=m.enabled,
        api_key_preview=item.api_key_preview,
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
        batches_used_today=item.batches_used_today,
        remaining_requests_today=item.remaining_requests_today,
        has_capacity=item.has_capacity,
        created_at=m.created_at,
        updated_at=m.updated_at,
    )


@filters_router.get(
    "/profile",
    response_model=FilterProfileResponse,
)
async def get_filter_profile(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> FilterProfileResponse:
    profile = await service.get_profile(current_user.user_id)
    return FilterProfileResponse.model_validate(profile)


@filters_router.put(
    "/profile",
    response_model=FilterProfileResponse,
)
async def update_filter_profile(
    request: FilterProfilePayload,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> FilterProfileResponse:
    updated = await service.update_profile(
        current_user.user_id,
        home_country_code=request.home_country_code,
        target_role_families=request.target_role_families,
        include_title_keywords=request.include_title_keywords,
        exclude_title_keywords=request.exclude_title_keywords,
        excluded_seniority=request.excluded_seniority,
        years_of_experience=request.years_of_experience,
        experience_tolerance_years=request.experience_tolerance_years,
        known_skills=request.known_skills,
        known_languages=request.known_languages,
        accepted_work_modes=request.accepted_work_modes,
        relocation_regions=request.relocation_regions,
        excluded_employment_types=request.excluded_employment_types,
        unknown_visa_policy=request.unknown_visa_policy,
        respect_remote_scope=request.respect_remote_scope,
        candidate_summary=request.candidate_summary,
    )
    return FilterProfileResponse.model_validate(updated)


@filters_router.get(
    "/options",
    response_model=FilterOptionsResponse,
)
async def get_filter_options(
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> FilterOptionsResponse:
    return FilterOptionsResponse.model_validate(service.get_options())


@filters_router.post(
    "/preview",
    response_model=FilterPreviewResponse,
)
async def preview_filter_profile(
    request: FilterProfilePayload,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> FilterPreviewResponse:
    draft = FilterProfile(
        user_id=current_user.user_id,
        home_country_code=request.home_country_code.strip().upper(),
        target_role_families=request.target_role_families,
        include_title_keywords=request.include_title_keywords,
        exclude_title_keywords=request.exclude_title_keywords,
        excluded_seniority=request.excluded_seniority,
        years_of_experience=request.years_of_experience,
        experience_tolerance_years=request.experience_tolerance_years,
        known_skills=request.known_skills,
        known_languages=request.known_languages,
        accepted_work_modes=request.accepted_work_modes,
        relocation_regions=request.relocation_regions,
        excluded_employment_types=request.excluded_employment_types,
        unknown_visa_policy=request.unknown_visa_policy,
        respect_remote_scope=request.respect_remote_scope,
        candidate_summary=request.candidate_summary,
    )
    result = await service.preview_profile(current_user.user_id, draft)
    return FilterPreviewResponse(
        evaluated_count=result.evaluated_count,
        counts=result.counts,
        top_rejection_rules=[
            RejectionRuleCount(rule=r["rule"], count=r["count"])
            for r in result.top_rejection_rules
        ],
        samples={
            dec: [
                PreviewSampleJobResponse(
                    id=s.id,
                    title=s.title,
                    company_name=s.company_name,
                    decision=s.decision,
                    rejection_reasons=s.rejection_reasons,
                    work_mode=s.work_mode,
                    countries=s.countries,
                )
                for s in items
            ]
            for dec, items in result.samples.items()
        },
    )


@filters_router.post(
    "/reevaluate",
    response_model=ReevaluateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def trigger_reevaluate(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> ReevaluateResponse:
    enqueued = await service.enqueue_reevaluate_all(current_user.user_id)
    msg = (
        "Full re-evaluation enqueued."
        if enqueued
        else "A re-evaluation is already queued."
    )
    return ReevaluateResponse(enqueued=enqueued, message=msg)


@filters_router.get(
    "/ai-models",
    response_model=AIModelListResponse,
)
async def list_ai_models(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> AIModelListResponse:
    items = await service.list_ai_models(current_user.user_id)
    return AIModelListResponse(items=[_to_ai_model_response(i) for i in items])


@filters_router.post(
    "/ai-models",
    response_model=AIModelResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_ai_model(
    request: AIModelCreateRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> AIModelResponse:
    created = await service.create_ai_model(
        current_user.user_id,
        agent_name=request.agent_name,
        provider=request.provider,
        model_id=request.model_id,
        priority=request.priority,
        enabled=request.enabled,
        api_key=request.api_key,
        jobs_batch_size=request.jobs_batch_size,
        input_tokens_per_job=request.input_tokens_per_job,
        output_tokens_per_job=request.output_tokens_per_job,
        max_input_tokens=request.max_input_tokens,
        max_output_tokens=request.max_output_tokens,
        temperature=request.temperature,
        approval_min_match_pct=request.approval_min_match_pct,
        max_batches_per_run=request.max_batches_per_run,
        min_seconds_between_requests=request.min_seconds_between_requests,
        max_requests_per_day=request.max_requests_per_day,
    )
    return _to_ai_model_response(created)


@filters_router.get(
    "/ai-models/{model_id}",
    response_model=AIModelResponse,
)
async def get_ai_model(
    model_id: UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> AIModelResponse:
    item = await service.get_ai_model(current_user.user_id, model_id)
    return _to_ai_model_response(item)


@filters_router.patch(
    "/ai-models/{model_id}",
    response_model=AIModelResponse,
)
async def update_ai_model(
    model_id: UUID,
    request: AIModelUpdateRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> AIModelResponse:
    updated = await service.update_ai_model(
        current_user.user_id,
        model_id,
        agent_name=request.agent_name,
        provider=request.provider,
        model_name=request.model_id,
        priority=request.priority,
        enabled=request.enabled,
        api_key=request.api_key,
        jobs_batch_size=request.jobs_batch_size,
        input_tokens_per_job=request.input_tokens_per_job,
        output_tokens_per_job=request.output_tokens_per_job,
        max_input_tokens=request.max_input_tokens,
        max_output_tokens=request.max_output_tokens,
        temperature=request.temperature,
        approval_min_match_pct=request.approval_min_match_pct,
        max_batches_per_run=request.max_batches_per_run,
        min_seconds_between_requests=request.min_seconds_between_requests,
        max_requests_per_day=request.max_requests_per_day,
    )
    return _to_ai_model_response(updated)


@filters_router.delete(
    "/ai-models/{model_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_ai_model(
    model_id: UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> Response:
    await service.delete_ai_model(current_user.user_id, model_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@filters_router.get(
    "/ai-status",
    response_model=AIStatusResponse,
)
async def get_ai_evaluation_status(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> AIStatusResponse:
    summary = await service.get_ai_status(current_user.user_id)
    return AIStatusResponse(
        enabled=summary.enabled,
        agent_name=summary.agent_name,
        model_id=summary.model_id,
        batch_size=summary.batch_size,
        pending_jobs=summary.pending_jobs,
        batches_used_today=summary.batches_used_today,
        daily_batch_limit=summary.daily_batch_limit,
        enabled_models_count=summary.enabled_models_count,
        available_models_count=summary.available_models_count,
        is_running=summary.is_running,
        last_batch_status=summary.last_batch_status,
        last_batch_error=summary.last_batch_error,
        last_batch_at=summary.last_batch_at,
    )


@filters_router.post(
    "/ai-evaluate",
    response_model=ReevaluateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def trigger_ai_evaluation(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[FilterService, Depends(get_filter_service)],
) -> ReevaluateResponse:
    ai_status = await service.get_ai_status(current_user.user_id)
    if not ai_status.enabled or ai_status.enabled_models_count == 0:
        return ReevaluateResponse(
            enqueued=False,
            message=(
                f"No enabled AI model is configured for {ai_status.agent_name}. "
                "Add and enable an AI model in Filter Settings first."
            ),
        )
    if ai_status.available_models_count == 0:
        return ReevaluateResponse(
            enqueued=False,
            message=(
                f"All enabled {ai_status.agent_name} AI models have reached their daily request limit. "
                "Add another model or wait for the 24h quota window to reset."
            ),
        )
    if ai_status.pending_jobs == 0:
        return ReevaluateResponse(
            enqueued=False,
            message=f"All eligible jobs have already been evaluated by {ai_status.agent_name}.",
        )
    enqueued = await service.enqueue_ai_evaluate_pending(current_user.user_id)
    msg = (
        f"{ai_status.agent_name} evaluation enqueued for {ai_status.pending_jobs} pending job(s)."
        if enqueued
        else f"A {ai_status.agent_name} evaluation run is already queued."
    )
    return ReevaluateResponse(enqueued=enqueued, message=msg)
