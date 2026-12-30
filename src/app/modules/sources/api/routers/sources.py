from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status

from app.dependencies import get_current_user
from app.modules.sources.api.schemas.source_schemas import (
    BulkCreateSourceItemResult,
    BulkCreateSourcesRequest,
    BulkCreateSourcesResponse,
    BulkUpdateScheduleRequest,
    BulkUpdateScheduleResponse,
    CreateSourceRequest,
    DetectedSourceResponse,
    DetectSourceRequest,
    JobSourceResponse,
    ProviderConfigFieldResponse,
    ScanRunResponse,
    SupportedProviderResponse,
    SupportedProvidersResponse,
    TriggerScanResponse,
    UpdateSourceRequest,
)
from app.modules.sources.application.dependencies.application_dependencies import (
    get_source_service,
)
from app.modules.sources.application.use_cases.source_crud_use_cases import SourceService
from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.shared.domain.pagination import Page, PageParams

sources_router = APIRouter(
    prefix="/sources",
    tags=["sources"],
    dependencies=[Depends(get_current_user)],
)


@sources_router.get(
    "/providers",
    response_model=SupportedProvidersResponse,
)
async def list_supported_providers(
    service: Annotated[SourceService, Depends(get_source_service)],
) -> SupportedProvidersResponse:
    items = service.list_supported_providers()
    return SupportedProvidersResponse(
        items=[
            SupportedProviderResponse(
                provider_kind=item.provider_kind,
                display_name=item.display_name,
                implementation=item.implementation,
                category=item.category,
                tier=item.tier,
                input_mode=item.input_mode,
                config_fields=[
                    ProviderConfigFieldResponse(
                        name=f.name,
                        label=f.label,
                        required=f.required,
                        placeholder=f.placeholder,
                        help_text=f.help_text,
                        field_type=f.field_type,
                    )
                    for f in item.config_fields
                ],
            )
            for item in items
        ]
    )


@sources_router.post(
    "/detect",
    response_model=DetectedSourceResponse,
)
async def detect_source(
    request: DetectSourceRequest,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> DetectedSourceResponse:
    detected = await service.detect_source(request.url)
    return DetectedSourceResponse(
        provider_kind=detected.provider_kind,
        provider_key=detected.provider_key,
        config=detected.config,
        suggested_name=detected.suggested_name,
        confidence=detected.confidence,
    )


@sources_router.post(
    "/bulk",
    response_model=BulkCreateSourcesResponse,
)
async def bulk_create_sources(
    request: BulkCreateSourcesRequest,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> BulkCreateSourcesResponse:
    summary = await service.bulk_create_sources(
        urls=request.urls,
        scan_interval_minutes=request.scan_interval_minutes,
        enabled=request.enabled,
        enqueue_initial_scan=request.enqueue_initial_scan,
    )
    return BulkCreateSourcesResponse(
        total=summary.total,
        created=summary.created,
        duplicates=summary.duplicates,
        failed=summary.failed,
        scans_enqueued=summary.scans_enqueued,
        results=[
            BulkCreateSourceItemResult(
                url=item.url,
                status=item.status,
                provider_kind=item.provider_kind,
                provider_key=item.provider_key,
                display_name=item.display_name,
                source_id=item.source_id,
                scan_enqueued=item.scan_enqueued,
                error=item.error,
            )
            for item in summary.results
        ],
    )


@sources_router.patch(
    "/schedule",
    response_model=BulkUpdateScheduleResponse,
)
async def update_all_source_schedules(
    request: BulkUpdateScheduleRequest,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> BulkUpdateScheduleResponse:
    updated_count = await service.update_all_schedules(
        scan_interval_minutes=request.scan_interval_minutes,
        only_enabled=request.only_enabled,
    )
    return BulkUpdateScheduleResponse(
        updated_count=updated_count,
        scan_interval_minutes=request.scan_interval_minutes,
    )


@sources_router.post(
    "",
    response_model=JobSourceResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_source(
    request: CreateSourceRequest,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> JobSourceResponse:
    created = await service.create_source(
        provider_kind=request.provider_kind,
        config=request.config,
        careers_url=request.careers_url,
        display_name=request.display_name,
        company_id=request.company_id,
        enabled=request.enabled,
        scan_interval_minutes=request.scan_interval_minutes,
    )
    return JobSourceResponse.model_validate(created)


@sources_router.get(
    "",
    response_model=Page[JobSourceResponse],
)
async def list_sources(
    service: Annotated[SourceService, Depends(get_source_service)],
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=100)] = 20,
    enabled: Annotated[bool | None, Query()] = None,
    provider_kind: Annotated[ProviderKind | None, Query()] = None,
    company_id: Annotated[UUID | None, Query()] = None,
) -> Page[JobSourceResponse]:
    result = await service.list_sources(
        params=PageParams(page=page, size=size),
        enabled=enabled,
        provider_kind=provider_kind,
        company_id=company_id,
    )
    return Page(
        items=[JobSourceResponse.model_validate(s) for s in result.items],
        total=result.total,
        page=result.page,
        size=result.size,
        pages=result.pages,
    )


@sources_router.get(
    "/{source_id}",
    response_model=JobSourceResponse,
)
async def get_source(
    source_id: UUID,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> JobSourceResponse:
    source = await service.get_source(source_id)
    return JobSourceResponse.model_validate(source)


@sources_router.patch(
    "/{source_id}",
    response_model=JobSourceResponse,
)
async def update_source(
    source_id: UUID,
    request: UpdateSourceRequest,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> JobSourceResponse:
    updated = await service.update_source(
        source_id,
        display_name=request.display_name,
        careers_url=request.careers_url,
        config=request.config,
        company_id=request.company_id,
        enabled=request.enabled,
        scan_interval_minutes=request.scan_interval_minutes,
        fields_set=set(request.model_fields_set),
    )
    return JobSourceResponse.model_validate(updated)


@sources_router.delete(
    "/{source_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_source(
    source_id: UUID,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> Response:
    await service.delete_source(source_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@sources_router.post(
    "/{source_id}/scan",
    response_model=TriggerScanResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def trigger_scan(
    source_id: UUID,
    service: Annotated[SourceService, Depends(get_source_service)],
) -> TriggerScanResponse:
    enqueued = await service.trigger_scan(source_id)
    msg = "Scan task enqueued." if enqueued else "A scan for this source is already queued."
    return TriggerScanResponse(source_id=source_id, enqueued=enqueued, message=msg)


@sources_router.get(
    "/{source_id}/runs",
    response_model=Page[ScanRunResponse],
)
async def list_source_runs(
    source_id: UUID,
    service: Annotated[SourceService, Depends(get_source_service)],
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> Page[ScanRunResponse]:
    result = await service.list_runs(source_id, PageParams(page=page, size=size))
    return Page(
        items=[ScanRunResponse.model_validate(r) for r in result.items],
        total=result.total,
        page=result.page,
        size=result.size,
        pages=result.pages,
    )
