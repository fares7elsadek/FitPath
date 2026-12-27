import pytest

from app.modules.applications.domain.entities.application_entity import DocumentType
from app.modules.applications.domain.services.document_renderer import DocumentRenderError
from app.modules.applications.domain.services.filename_builder import build_pdf_filename
from app.modules.applications.domain.services.prompt_renderer import (
    PromptContext,
    render_prompt,
)
from app.modules.applications.domain.services.yaml_validator import (
    strip_markdown_fences,
    validate_document_yaml,
)
from app.modules.applications.infrastructure.renderers.rendercv_renderer import (
    RenderCvDocumentRenderer,
)
from app.shared.domain.exceptions import ValidationException


def test_render_prompt_substitutes_placeholders_in_single_pass() -> None:
    template = (
        "Role: [job_title] at [company_name]\n"
        "Candidate: [candidate_name]\n"
        "JD:\n[job_description]\n"
        "Base:\n[base_cv_yaml]"
    )
    rendered = render_prompt(
        template,
        PromptContext(
            job_description="We use [company_name] brackets literally in our JD.",
            job_title="Backend Engineer",
            company_name="NavVis",
            candidate_name="Fares Elsadek",
            base_cv_yaml="cv:\n  name: Fares Elsadek",
        ),
    )
    assert "Role: Backend Engineer at NavVis" in rendered
    assert "Candidate: Fares Elsadek" in rendered
    # Single-pass guarantee: literal [company_name] inside job_description must stay untouched
    assert "We use [company_name] brackets literally in our JD." in rendered
    assert "cv:\n  name: Fares Elsadek" in rendered


def test_build_pdf_filename_sanitizes_and_formats() -> None:
    cv_name = build_pdf_filename(
        pattern="{candidate_name}_{job_title}_{company_name}_{doc_type}",
        candidate_name="Fares Elsadek",
        job_title="Backend Engineer (Python / Go)",
        company_name="NavVis GmbH — München",
        doc_type=DocumentType.CV,
    )
    assert cv_name == "Fares_Elsadek_Backend_Engineer_Python_Go_NavVis_GmbH_Munchen_CV.pdf"

    cl_name = build_pdf_filename(
        pattern="{company_name}-{doc_type}",
        candidate_name="Fares",
        job_title="SWE",
        company_name="../../evil\\name",
        doc_type=DocumentType.COVER_LETTER,
    )
    assert "/" not in cl_name and "\\" not in cl_name and ".." not in cl_name
    assert cl_name.endswith("_Cover_Letter.pdf") or cl_name.endswith("-Cover_Letter.pdf")


def test_yaml_validator_strips_fences_detects_mode_and_blocks_typst_lfi() -> None:
    fenced = "```yaml\ncv:\n  name: Fares Elsadek\n```"
    assert strip_markdown_fences(fenced) == "cv:\n  name: Fares Elsadek"

    v_cv = validate_document_yaml(fenced, DocumentType.CV)
    assert v_cv.renderer_mode == "rendercv"

    # Cover letter accepts plain text (including fenced text) and splits into line blocks
    v_cl_typst = validate_document_yaml(
        "```text\nFares Elsadek\nCairo, Egypt\n\nDear Hiring Team,\n\nHello!\n\nBest regards,\nFares\n```",
        DocumentType.COVER_LETTER,
    )
    assert v_cl_typst.renderer_mode == "typst_cover_letter"
    assert v_cl_typst.cover_letter_blocks == (
        ("Fares Elsadek", "Cairo, Egypt"),
        ("Dear Hiring Team,",),
        ("Hello!",),
        ("Best regards,", "Fares"),
    )

    with pytest.raises(ValidationException, match="Cover letter text cannot be empty"):
        validate_document_yaml("   \n\n  ", DocumentType.COVER_LETTER)

    # Reject Typst local file read attempts
    with pytest.raises(ValidationException, match="disallowed Typst"):
        validate_document_yaml(
            'cv:\n  name: "#read(\\"/etc/passwd\\")"\n',
            DocumentType.CV,
        )

    # Reject missing root key
    with pytest.raises(ValidationException, match="top-level 'cv:'"):
        validate_document_yaml("foo: bar", DocumentType.CV)


async def test_typst_cover_letter_produces_valid_pdf_from_plain_text() -> None:
    renderer = RenderCvDocumentRenderer(max_concurrency=1, timeout_seconds=30.0)

    # Include Typst special characters (#, *, $, [, ]) to prove JSON binding escapes safely
    cl_text = """
Fares Elsadek
Backend Engineer
Cairo, Egypt · fares@example.com · github.com/fares7elsadek

December 27, 2026

Hiring Team
NavVis

Re: Application for Backend Engineer (Python / C#)

Dear Hiring Team,

I build resilient backend APIs with Python, FastAPI, C#, and $100% test coverage [note].

Looking forward to discussing *microservices* and #1 engineering quality at NavVis.

Best regards,
Fares Elsadek
"""
    cl_pdf = await renderer.render_pdf(yaml_content=cl_text, doc_type=DocumentType.COVER_LETTER)
    assert cl_pdf.startswith(b"%PDF-")
    assert len(cl_pdf) > 2000


async def test_rendercv_produces_valid_pdf() -> None:
    renderer = RenderCvDocumentRenderer(max_concurrency=1, timeout_seconds=30.0)

    cv_yaml = """
cv:
  name: Fares Elsadek
  location: Cairo, Egypt
  email: fares@example.com
  sections:
    experience:
      - company: FitPath
        position: Backend Engineer
        start_date: 2025-01
        end_date: present
        highlights:
          - Built FastAPI and PostgreSQL services
"""
    cv_pdf = await renderer.render_pdf(yaml_content=cv_yaml, doc_type=DocumentType.CV)
    assert cv_pdf.startswith(b"%PDF-")
    assert len(cv_pdf) > 2000

    # Invalid RenderCV field raises DocumentRenderError (422)
    with pytest.raises(DocumentRenderError):
        await renderer.render_pdf(
            yaml_content="cv:\n  name: Fares\n  email: not-an-email\n",
            doc_type=DocumentType.CV,
        )
