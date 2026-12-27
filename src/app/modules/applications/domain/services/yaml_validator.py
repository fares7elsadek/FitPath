from dataclasses import dataclass
import re
from typing import Any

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

_CODE_FENCE_RE = re.compile(
    r"^\s*```(?:ya?ml|te?xt|markdown|md)?\s*\n(.*?)\n\s*```\s*$",
    re.DOTALL | re.IGNORECASE,
)
_PARAGRAPH_SPLIT_RE = re.compile(r"\n[ \t]*\n+")


@dataclass(frozen=True, slots=True)
class ValidatedDocumentYaml:
    cleaned_yaml: str
    renderer_mode: str  # "rendercv" | "typst_cover_letter"
    parsed_data: dict[str, Any]
    cover_letter_blocks: tuple[tuple[str, ...], ...] = ()


def strip_markdown_fences(raw_text: str) -> str:
    """Allow users to paste directly from ChatGPT/Claude even if wrapped in ``` fences."""
    stripped = raw_text.strip()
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


def _parse_cover_letter_blocks(cleaned_text: str) -> tuple[tuple[str, ...], ...]:
    normalized = cleaned_text.replace("\r\n", "\n").replace("\r", "\n")
    raw_blocks = _PARAGRAPH_SPLIT_RE.split(normalized)
    blocks: list[tuple[str, ...]] = []
    for raw_block in raw_blocks:
        lines = tuple(line.strip() for line in raw_block.split("\n") if line.strip())
        if lines:
            blocks.append(lines)
    return tuple(blocks)


def validate_document_yaml(raw_yaml: str, doc_type: DocumentType) -> ValidatedDocumentYaml:
    """Validate CV (RenderCV v2 YAML) or Cover Letter (plain text)."""
    cleaned = strip_markdown_fences(raw_yaml)
    label = "CV YAML" if doc_type == DocumentType.CV else "Cover letter text"

    if not cleaned:
        raise ValidationException(f"{label} cannot be empty.")

    if len(cleaned.encode("utf-8")) > MAX_YAML_BYTES:
        raise ValidationException(
            f"{label} exceeds maximum size of {MAX_YAML_BYTES // 1024} KB."
        )

    if doc_type == DocumentType.COVER_LETTER:
        normalized = cleaned.replace("\r\n", "\n").replace("\r", "\n")
        blocks = _parse_cover_letter_blocks(normalized)
        if not blocks:
            raise ValidationException("Cover letter text must include at least one paragraph.")
        return ValidatedDocumentYaml(
            cleaned_yaml=normalized,
            renderer_mode="typst_cover_letter",
            parsed_data={},
            cover_letter_blocks=blocks,
        )

    try:
        parsed = yaml.safe_load(cleaned)
    except yaml.YAMLError as exc:
        raise ValidationException(f"Invalid YAML syntax: {exc}") from exc

    if not isinstance(parsed, dict):
        raise ValidationException("YAML root must be a mapping (starting with 'cv:').")

    _check_typst_safety(parsed)

    if "cv" not in parsed or not isinstance(parsed["cv"], dict):
        raise ValidationException(
            "CV YAML must contain a top-level 'cv:' mapping (RenderCV v2 format)."
        )
    return ValidatedDocumentYaml(
        cleaned_yaml=cleaned,
        renderer_mode="rendercv",
        parsed_data=parsed,
    )
