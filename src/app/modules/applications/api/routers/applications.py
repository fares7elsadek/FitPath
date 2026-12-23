from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status

from app.dependencies import get_current_user
from app.modules.applications.api.schemas.application_schemas import (
    AddNoteRequest,
    ApplicationBoardResponse,
    ApplicationDetailResponse,
    ApplicationDocumentResponse,
    ApplicationEventResponse,
    ApplicationInterviewResponse,
    ApplicationSettingsPayload,
    ApplicationSettingsResponse,
    ApplicationSummaryResponse,
    CreateInterviewRequest,
    CreateManualApplicationRequest,
    ExtractJobUrlRequest,
    ExtractJobUrlResponse,
    GeneratePdfRequest,
    RenderedPromptResponse,
    SaveDocumentYamlRequest,
    StartFromJobResponse,
    TestRenderBaseCvRequest,
    UpdateApplicationRequest,
    UpdateInterviewRequest,
)
from app.modules.applications.application.dependencies.application_dependencies import (
    get_application_service,
)
from app.modules.applications.application.use_cases.application_use_cases import (
    ApplicationService,
)
from app.modules.applications.domain.entities.application_entity import (
    ApplicationStatus,
    DocumentType,
)
from app.modules.applications.domain.repository.application_repository import (
    ApplicationListFilters,
    ApplicationListRow,
)
from app.modules.applications.domain.services.prompt_renderer import SUPPORTED_PLACEHOLDERS
from app.shared.domain.current_user import CurrentUser
from app.shared.domain.pagination import Page, PageParams

applications_router = APIRouter(
    prefix="/applications",
    tags=["applications"],
    dependencies=[Depends(get_current_user)],
)


def _to_summary(row: ApplicationListRow) -> ApplicationSummaryResponse:
    a = row.application
    return ApplicationSummaryResponse(
        id=a.id,
        job_id=a.job_id,
        company_id=a.company_id,
        company_name=a.company_name,
        company_logo_url=row.company_logo_url,
        job_title=a.job_title,
        job_url=a.job_url,
        location_summary=a.location_summary,
        work_mode=a.work_mode,
        status=a.status,
        applied_at=a.applied_at,
        next_follow_up_at=a.next_follow_up_at,
        recruiter_name=a.recruiter_name,
        salary_expected=a.salary_expected,
        salary_offered=a.salary_offered,
        has_cv_yaml=row.has_cv_yaml,
        has_cover_letter_yaml=row.has_cover_letter_yaml,
        cv_last_generated_at=row.cv_last_generated_at,
        cover_letter_last_generated_at=row.cover_letter_last_generated_at,
        interview_count=row.interview_count,
        status_changed_at=a.status_changed_at,
        created_at=a.created_at,
        updated_at=a.updated_at,
    )


# ---------- Settings & Prompt Config ----------


@applications_router.get(
    "/settings",
    response_model=ApplicationSettingsResponse,
)
async def get_application_settings(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationSettingsResponse:
    settings = await service.get_settings(
        current_user.user_id,
        default_candidate_name=current_user.username,
    )
    return ApplicationSettingsResponse(
        id=settings.id,
        user_id=settings.user_id,
        candidate_name=settings.candidate_name,
        prompt_template=settings.prompt_template,
        base_cv_yaml=settings.base_cv_yaml,
        filename_pattern=settings.filename_pattern,
        supported_placeholders=list(SUPPORTED_PLACEHOLDERS),
        created_at=settings.created_at,
        updated_at=settings.updated_at,
    )


@applications_router.put(
    "/settings",
    response_model=ApplicationSettingsResponse,
)
async def update_application_settings(
    request: ApplicationSettingsPayload,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationSettingsResponse:
    saved = await service.update_settings(
        current_user.user_id,
        candidate_name=request.candidate_name,
        prompt_template=request.prompt_template,
        base_cv_yaml=request.base_cv_yaml,
        filename_pattern=request.filename_pattern,
    )
    return ApplicationSettingsResponse(
        id=saved.id,
        user_id=saved.user_id,
        candidate_name=saved.candidate_name,
        prompt_template=saved.prompt_template,
        base_cv_yaml=saved.base_cv_yaml,
        filename_pattern=saved.filename_pattern,
        supported_placeholders=list(SUPPORTED_PLACEHOLDERS),
        created_at=saved.created_at,
        updated_at=saved.updated_at,
    )


@applications_router.post(
    "/settings/test-cv-pdf",
    responses={200: {"content": {"application/pdf": {}}}},
)
async def test_render_base_cv_pdf(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
    request: TestRenderBaseCvRequest | None = None,
) -> Response:
    pdf_bytes, filename = await service.test_render_base_cv(
        current_user.user_id,
        yaml_override=request.yaml_content if request else None,
        default_candidate_name=current_user.username,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Document-Filename": filename,
        },
    )


# ---------- Board & List & Create ----------


@applications_router.get(
    "/board",
    response_model=ApplicationBoardResponse,
)
async def get_applications_board(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
    include_closed: Annotated[bool, Query()] = False,
) -> ApplicationBoardResponse:
    board = await service.get_board(current_user.user_id, include_closed=include_closed)
    return ApplicationBoardResponse(
        counts_by_status=board.counts_by_status,
        total_active=board.total_active,
        total_applied_ever=board.total_applied_ever,
        overdue_follow_ups=board.overdue_follow_ups,
        upcoming_interviews=board.upcoming_interviews,
        items=[_to_summary(row) for row in board.items],
    )


@applications_router.get(
    "",
    response_model=Page[ApplicationSummaryResponse],
)
async def list_applications(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=100)] = 20,
    app_status: Annotated[ApplicationStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query()] = None,
    has_follow_up: Annotated[bool | None, Query()] = None,
    include_archived: Annotated[bool, Query()] = False,
    sort: Annotated[Literal["updated", "applied", "follow_up", "company"], Query()] = "updated",
) -> Page[ApplicationSummaryResponse]:
    result = await service.list_applications(
        current_user.user_id,
        ApplicationListFilters(
            status=app_status,
            query=q,
            has_follow_up=has_follow_up,
            include_archived=include_archived,
            sort=sort,
        ),
        PageParams(page=page, size=size),
    )
    return Page(
        items=[_to_summary(r) for r in result.items],
        total=result.total,
        page=result.page,
        size=result.size,
        pages=result.pages,
    )


@applications_router.post(
    "/extract-url",
    response_model=ExtractJobUrlResponse,
)
async def extract_job_url(
    request: ExtractJobUrlRequest,
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ExtractJobUrlResponse:
    extracted = await service.extract_job_from_url(request.url)
    return ExtractJobUrlResponse(
        fetched=extracted.fetched,
        partial=extracted.partial,
        source_method=extracted.source_method,
        job_url=extracted.job_url,
        company_name=extracted.company_name,
        job_title=extracted.job_title,
        location_summary=extracted.location_summary,
        work_mode=extracted.work_mode,
        job_description=extracted.job_description,
        warning=extracted.warning,
    )


@applications_router.post(
    "/from-job/{job_id}",
    response_model=StartFromJobResponse,
    status_code=status.HTTP_201_CREATED,
)
async def start_application_from_job(
    job_id: UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> StartFromJobResponse:
    app, created = await service.start_from_job(
        user_id=current_user.user_id,
        job_id=job_id,
        default_candidate_name=current_user.username,
    )
    return StartFromJobResponse(
        application_id=app.id,
        status=app.status,
        created=created,
    )


@applications_router.post(
    "",
    response_model=ApplicationDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_manual_application(
    request: CreateManualApplicationRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationDetailResponse:
    created = await service.create_manual(
        user_id=current_user.user_id,
        company_name=request.company_name,
        job_title=request.job_title,
        job_url=request.job_url,
        location_summary=request.location_summary,
        work_mode=request.work_mode,
        job_description=request.job_description,
        status=request.status,
        notes=request.notes,
        default_candidate_name=current_user.username,
    )
    detail = await service.get_detail(created.id, current_user.user_id)
    return _to_detail_response(detail)


def _to_detail_response(detail: object) -> ApplicationDetailResponse:
    from app.modules.applications.domain.repository.application_repository import (  # noqa: PLC0415
        ApplicationDetailData,
    )

    assert isinstance(detail, ApplicationDetailData)
    a = detail.application
    return ApplicationDetailResponse(
        id=a.id,
        job_id=a.job_id,
        company_id=a.company_id,
        company_name=a.company_name,
        company_logo_url=detail.company_logo_url,
        job_title=a.job_title,
        job_url=a.job_url,
        location_summary=a.location_summary,
        work_mode=a.work_mode,
        job_description=a.job_description,
        status=a.status,
        applied_at=a.applied_at,
        next_follow_up_at=a.next_follow_up_at,
        recruiter_name=a.recruiter_name,
        recruiter_email=a.recruiter_email,
        recruiter_url=a.recruiter_url,
        salary_expected=a.salary_expected,
        salary_offered=a.salary_offered,
        notes=a.notes,
        status_changed_at=a.status_changed_at,
        created_at=a.created_at,
        updated_at=a.updated_at,
        cv_document=(
            ApplicationDocumentResponse.model_validate(detail.cv_document)
            if detail.cv_document
            else None
        ),
        cover_letter_document=(
            ApplicationDocumentResponse.model_validate(detail.cover_letter_document)
            if detail.cover_letter_document
            else None
        ),
        interviews=[
            ApplicationInterviewResponse.model_validate(i) for i in detail.interviews
        ],
        events=[ApplicationEventResponse.model_validate(e) for e in detail.events],
    )


# ---------- Single Application Workspace ----------


@applications_router.get(
    "/{application_id}",
    response_model=ApplicationDetailResponse,
)
async def get_application_detail(
    application_id: UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationDetailResponse:
    detail = await service.get_detail(application_id, current_user.user_id)
    return _to_detail_response(detail)


@applications_router.patch(
    "/{application_id}",
    response_model=ApplicationDetailResponse,
)
async def update_application(
    application_id: UUID,
    request: UpdateApplicationRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationDetailResponse:
    await service.update_application(
        application_id=application_id,
        user_id=current_user.user_id,
        fields_set=set(request.model_fields_set),
        status=request.status,
        status_note=request.status_note,
        company_name=request.company_name,
        job_title=request.job_title,
        job_url=request.job_url,
        location_summary=request.location_summary,
        work_mode=request.work_mode,
        job_description=request.job_description,
        applied_at=request.applied_at,
        next_follow_up_at=request.next_follow_up_at,
        recruiter_name=request.recruiter_name,
        recruiter_email=request.recruiter_email,
        recruiter_url=request.recruiter_url,
        salary_expected=request.salary_expected,
        salary_offered=request.salary_offered,
        notes=request.notes,
    )
    detail = await service.get_detail(application_id, current_user.user_id)
    return _to_detail_response(detail)


@applications_router.delete(
    "/{application_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_application(
    application_id: UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> Response:
    await service.delete_application(application_id, current_user.user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- Prompt & Ephemeral PDF Documents ----------


@applications_router.get(
    "/{application_id}/prompt",
    response_model=RenderedPromptResponse,
)
async def get_application_prompt(
    application_id: UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> RenderedPromptResponse:
    rendered, _ = await service.get_rendered_prompt(
        application_id=application_id,
        user_id=current_user.user_id,
        default_candidate_name=current_user.username,
    )
    return RenderedPromptResponse(
        application_id=application_id,
        rendered_prompt=rendered,
        placeholders=list(SUPPORTED_PLACEHOLDERS),
    )


@applications_router.put(
    "/{application_id}/documents/{doc_type}",
    response_model=ApplicationDocumentResponse,
)
async def save_application_document_yaml(
    application_id: UUID,
    doc_type: DocumentType,
    request: SaveDocumentYamlRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationDocumentResponse:
    saved = await service.save_document_yaml(
        application_id=application_id,
        user_id=current_user.user_id,
        doc_type=doc_type,
        yaml_content=request.yaml_content,
    )
    return ApplicationDocumentResponse.model_validate(saved)


@applications_router.post(
    "/{application_id}/documents/{doc_type}/pdf",
    responses={200: {"content": {"application/pdf": {}}}},
)
async def generate_application_document_pdf(
    application_id: UUID,
    doc_type: DocumentType,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
    request: GeneratePdfRequest | None = None,
) -> Response:
    pdf_bytes, filename = await service.generate_document_pdf(
        application_id=application_id,
        user_id=current_user.user_id,
        doc_type=doc_type,
        yaml_override=request.yaml_content if request else None,
        save_yaml=request.save_yaml if request else True,
        default_candidate_name=current_user.username,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Document-Filename": filename,
        },
    )


# ---------- Interviews & Notes ----------


@applications_router.post(
    "/{application_id}/interviews",
    response_model=ApplicationInterviewResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_application_interview(
    application_id: UUID,
    request: CreateInterviewRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationInterviewResponse:
    created = await service.add_interview(
        application_id=application_id,
        user_id=current_user.user_id,
        round_name=request.round_name,
        kind=request.kind,
        scheduled_at=request.scheduled_at,
        interviewer_name=request.interviewer_name,
        meeting_url=request.meeting_url,
        outcome=request.outcome,
        notes=request.notes,
    )
    return ApplicationInterviewResponse.model_validate(created)


@applications_router.patch(
    "/{application_id}/interviews/{interview_id}",
    response_model=ApplicationInterviewResponse,
)
async def update_application_interview(
    application_id: UUID,
    interview_id: UUID,
    request: UpdateInterviewRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationInterviewResponse:
    updated = await service.update_interview(
        application_id=application_id,
        interview_id=interview_id,
        user_id=current_user.user_id,
        fields_set=set(request.model_fields_set),
        round_name=request.round_name,
        kind=request.kind,
        scheduled_at=request.scheduled_at,
        interviewer_name=request.interviewer_name,
        meeting_url=request.meeting_url,
        outcome=request.outcome,
        notes=request.notes,
    )
    return ApplicationInterviewResponse.model_validate(updated)


@applications_router.delete(
    "/{application_id}/interviews/{interview_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_application_interview(
    application_id: UUID,
    interview_id: UUID,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> Response:
    await service.delete_interview(
        application_id=application_id,
        interview_id=interview_id,
        user_id=current_user.user_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@applications_router.post(
    "/{application_id}/notes",
    response_model=ApplicationEventResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_application_note(
    application_id: UUID,
    request: AddNoteRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    service: Annotated[ApplicationService, Depends(get_application_service)],
) -> ApplicationEventResponse:
    event = await service.add_note(
        application_id=application_id,
        user_id=current_user.user_id,
        message=request.message,
    )
    return ApplicationEventResponse.model_validate(event)
