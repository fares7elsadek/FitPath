from dataclasses import dataclass
import re
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError
import yaml

from app.modules.applications.domain.entities.application_entity import DocumentType
from app.shared.domain.exceptions import ValidationException

MAX_YAML_BYTES = 100 * 1024  # 100 KB

# Block Typst file-system access and code-import directives that could cause LFI
_UNSAFE_TYPST_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"#\s*read\s*\(", re.IGNORECASE),
    re.compile(r"#\s*include\b", re.IGNORECASE),
    re.compile(r"#\s*import\b", re.IGNORECASE),
    re.compile(r"#\s*(?:csv|json|yaml|toml|xml|bytes|cbor)\s*\(", re.IGNORECASE),
    re.compile(r"#\s*image\s*\(\s*[\"'](?:\.\.|/|\\|[a-zA-Z]:)", re.IGNORECASE),
    re.compile(r"#\s*plugin\s*\(", re.IGNORECASE),
)

_CODE_FENCE_RE = re.compile(r"^\s*```(?:ya?ml)?\s*\n(.*?)\n\s*```\s*$", re.DOTALL | re.IGNORECASE)


class CoverLetterPayload(BaseModel):
    """Structured schema for clean cover_letter: YAML documents."""

    model_config = ConfigDict(extra="ignore")

    sender_name: str = Field(min_length=1, max_length=200)
    sender_title: str | None = Field(default=None, max_length=200)
    sender_email: str | None = Field(default=None, max_length=200)
    sender_phone: str | None = Field(default=None, max_length=80)
    sender_location: str | None = Field(default=None, max_length=200)
    sender_links: list[str] = Field(default_factory=list)
    date: str | None = Field(default=None, max_length=80)
    recipient_name: str = Field(default="Hiring Team", max_length=200)
    company_name: str = Field(min_length=1, max_length=200)
    company_location: str | None = Field(default=None, max_length=200)
    role_title: str | None = Field(default=None, max_length=250)
    subject: str | None = Field(default=None, max_length=300)
    salutation: str = Field(default="Dear Hiring Team,", max_length=200)
    paragraphs: list[str] = Field(min_length=1)
    closing: str = Field(default="Best regards,", max_length=120)
    signature: str | None = Field(default=None, max_length=200)


@dataclass(frozen=True, slots=True)
class ValidatedDocumentYaml:
    cleaned_yaml: str
    renderer_mode: str  # "rendercv" | "typst_cover_letter"
    parsed_data: dict[str, Any]
    cover_letter: CoverLetterPayload | None = None


def strip_markdown_fences(raw_yaml: str) -> str:
    """Allow users to paste directly from ChatGPT/Claude even if wrapped in ```yaml fences."""
    stripped = raw_yaml.strip()
    match = _CODE_FENCE_RE.match(stripped)
    return match.group(1).strip() if match else stripped


def _check_typst_safety(value: Any) -> None:
    if isinstance(value, str):
        for pat in _UNSAFE_TYPST_PATTERNS:
            if pat.search(value):
                raise ValidationException(
                    "YAML contains a disallowed Typst directive (file access or external import is blocked)."
                )
    elif isinstance(value, dict):
        for k, v in value.items():
            _check_typst_safety(k)
            _check_typst_safety(v)
    elif isinstance(value, list):
        for item in value:
            _check_typst_safety(item)


def validate_document_yaml(raw_yaml: str, doc_type: DocumentType) -> ValidatedDocumentYaml:
    """Validate YAML syntax, safety, and root schema for CV or Cover Letter."""
    cleaned = strip_markdown_fences(raw_yaml)
    if not cleaned:
        raise ValidationException("YAML content cannot be empty.")

    if len(cleaned.encode("utf-8")) > MAX_YAML_BYTES:
        raise ValidationException(f"YAML content exceeds maximum size of {MAX_YAML_BYTES // 1024} KB.")

    try:
        parsed = yaml.safe_load(cleaned)
    except yaml.YAMLError as exc:
        raise ValidationException(f"Invalid YAML syntax: {exc}") from exc

    if not isinstance(parsed, dict):
        raise ValidationException("YAML root must be a mapping (e.g. starting with 'cv:' or 'cover_letter:').")

    _check_typst_safety(parsed)

    if doc_type == DocumentType.CV:
        if "cv" not in parsed or not isinstance(parsed["cv"], dict):
            raise ValidationException(
                "CV YAML must contain a top-level 'cv:' mapping (RenderCV v2 format)."
            )
        return ValidatedDocumentYaml(
            cleaned_yaml=cleaned,
            renderer_mode="rendercv",
            parsed_data=parsed,
        )

    # Cover Letter auto-detection: supports both `cover_letter:` (Typst letter) and `cv:` (RenderCV)
    if "cover_letter" in parsed and isinstance(parsed["cover_letter"], dict):
        try:
            cl = CoverLetterPayload.model_validate(parsed["cover_letter"])
        except ValidationError as exc:
            first = exc.errors()[0]
            loc = ".".join(str(p) for p in first.get("loc", ()))
            msg = first.get("msg", "Invalid value")
            raise ValidationException(f"Invalid cover_letter YAML field '{loc}': {msg}") from exc
        return ValidatedDocumentYaml(
            cleaned_yaml=cleaned,
            renderer_mode="typst_cover_letter",
            parsed_data=parsed,
            cover_letter=cl,
        )

    if "cv" in parsed and isinstance(parsed["cv"], dict):
        return ValidatedDocumentYaml(
            cleaned_yaml=cleaned,
            renderer_mode="rendercv",
            parsed_data=parsed,
        )

    raise ValidationException(
        "Cover letter YAML must contain either a top-level 'cover_letter:' mapping or a RenderCV 'cv:' mapping."
    )
