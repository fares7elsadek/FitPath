import re
import unicodedata

from app.modules.applications.domain.entities.application_entity import (
    DEFAULT_FILENAME_PATTERN,
    DocumentType,
)

_DOC_LABELS: dict[DocumentType, str] = {
    DocumentType.CV: "CV",
    DocumentType.COVER_LETTER: "Cover_Letter",
}

_SAFE_TOKEN_RE = re.compile(r"[^A-Za-z0-9]+")
_MULTI_UNDERSCORE_RE = re.compile(r"_+")
_PATTERN_FIELD_RE = re.compile(r"\{(candidate_name|job_title|company_name|doc_type)\}")


def _sanitize_segment(value: str, *, max_len: int = 48) -> str:
    # Transliterate Unicode accents to ASCII so HTTP Content-Disposition filenames are portable
    ascii_str = (
        unicodedata.normalize("NFKD", value)
        .encode("ascii", "ignore")
        .decode("ascii")
        .strip()
    )
    cleaned = _SAFE_TOKEN_RE.sub("_", ascii_str).strip("_")
    return cleaned[:max_len].strip("_")


def build_pdf_filename(
    *,
    pattern: str | None,
    candidate_name: str,
    job_title: str,
    company_name: str,
    doc_type: DocumentType,
) -> str:
    """Build a filesystem- and HTTP-header-safe ``.pdf`` filename."""
    effective_pattern = (pattern or "").strip() or DEFAULT_FILENAME_PATTERN

    replacements = {
        "candidate_name": _sanitize_segment(candidate_name, max_len=40) or "Candidate",
        "job_title": _sanitize_segment(job_title, max_len=50) or "Role",
        "company_name": _sanitize_segment(company_name, max_len=40) or "Company",
        "doc_type": _DOC_LABELS[doc_type],
    }

    rendered = _PATTERN_FIELD_RE.sub(lambda m: replacements[m.group(1)], effective_pattern)
    # Strip any remaining unsafe characters from literal pattern parts
    rendered = rendered.removesuffix(".pdf").removesuffix(".PDF")
    rendered = re.sub(r"[^A-Za-z0-9._-]+", "_", rendered)
    rendered = _MULTI_UNDERSCORE_RE.sub("_", rendered).strip("._-")

    if not rendered:
        rendered = f"{replacements['candidate_name']}_{replacements['doc_type']}"

    return f"{rendered[:140]}.pdf"
