import asyncio
from datetime import UTC, datetime
import json
import logging
from pathlib import Path
import re
import shutil
import sys
import tempfile

import rendercv_fonts  # type: ignore[import-untyped]
import typst

from app.modules.applications.domain.entities.application_entity import DocumentType
from app.modules.applications.domain.services.document_renderer import DocumentRenderError
from app.modules.applications.domain.services.yaml_validator import (
    CoverLetterPayload,
    validate_document_yaml,
)

logger = logging.getLogger(__name__)

_COVER_LETTER_TEMPLATE = Path(__file__).with_name("cover_letter.typ")
_ANSI_ESCAPE_RE = re.compile(r"\x1b\[[0-9;]*[a-zA-Z]")


def _strip_ansi(raw: str) -> str:
    return _ANSI_ESCAPE_RE.sub("", raw).strip()


def _resolve_rendercv_command() -> list[str]:
    venv_dir = Path(sys.executable).resolve().parent
    for candidate_name in ("rendercv.exe", "rendercv"):
        candidate = venv_dir / candidate_name
        if candidate.is_file():
            return [str(candidate)]
    found = shutil.which("rendercv")
    if found:
        return [found]
    return [sys.executable, "-m", "rendercv"]


class RenderCvDocumentRenderer:
    """Ephemeral PDF renderer backed by RenderCV (for CVs) and Typst (for cover letters).

    Compiles strictly inside a ``tempfile.TemporaryDirectory`` that is deleted
    immediately after reading PDF bytes into memory, serialized via an
    ``asyncio.Semaphore`` to cap peak memory on small VMs.
    """

    def __init__(
        self,
        *,
        max_concurrency: int = 1,
        timeout_seconds: float = 30.0,
    ) -> None:
        self._semaphore = asyncio.Semaphore(max(1, max_concurrency))
        self._timeout_seconds = timeout_seconds
        self._font_paths = [str(p) for p in rendercv_fonts.paths_to_font_folders]

    async def render_pdf(self, *, yaml_content: str, doc_type: DocumentType) -> bytes:
        validated = validate_document_yaml(yaml_content, doc_type)

        async with self._semaphore:
            if validated.renderer_mode == "typst_cover_letter":
                assert validated.cover_letter is not None
                return await asyncio.wait_for(
                    asyncio.to_thread(self._compile_cover_letter_sync, validated.cover_letter),
                    timeout=self._timeout_seconds,
                )
            return await self._compile_rendercv_async(validated.cleaned_yaml)

    async def _compile_rendercv_async(self, cleaned_yaml: str) -> bytes:
        cmd_prefix = _resolve_rendercv_command()
        with tempfile.TemporaryDirectory(prefix="fitpath-rendercv-") as tmp_dir:
            tmp_path = Path(tmp_dir)
            input_yaml = tmp_path / "input.yaml"
            output_pdf = tmp_path / "output.pdf"
            output_typ = tmp_path / "output.typ"
            input_yaml.write_text(cleaned_yaml, encoding="utf-8")

            cmd = [
                *cmd_prefix,
                "render",
                str(input_yaml),
                "--dont-generate-markdown",
                "--dont-generate-html",
                "--dont-generate-png",
                "--pdf-path",
                str(output_pdf),
                "--typst-path",
                str(output_typ),
                "--quiet",
            ]

            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=str(tmp_path),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            try:
                stdout_b, stderr_b = await asyncio.wait_for(
                    proc.communicate(),
                    timeout=self._timeout_seconds,
                )
            except TimeoutError as exc:
                proc.kill()
                await proc.communicate()
                raise DocumentRenderError(
                    "RenderCV timed out while generating the PDF."
                ) from exc

            if proc.returncode != 0 or not output_pdf.is_file():
                combined = _strip_ansi(
                    (stderr_b.decode("utf-8", errors="replace") or "")
                    + "\n"
                    + (stdout_b.decode("utf-8", errors="replace") or "")
                ).strip()
                snippet = combined[-1500:] if combined else "RenderCV failed to compile the YAML."
                logger.info("RenderCV compilation failed: %s", snippet)
                raise DocumentRenderError(f"RenderCV validation/render error:\n{snippet}")

            pdf_bytes = output_pdf.read_bytes()
            if not pdf_bytes.startswith(b"%PDF-"):
                raise DocumentRenderError("RenderCV produced an invalid PDF output.")
            return pdf_bytes

    def _compile_cover_letter_sync(self, payload: CoverLetterPayload) -> bytes:
        template_source = _COVER_LETTER_TEMPLATE.read_text(encoding="utf-8")
        data_dict = payload.model_dump()
        if not data_dict.get("date"):
            data_dict["date"] = datetime.now(UTC).strftime("%B %d, %Y")
        data_dict["paragraphs"] = [p.strip() for p in payload.paragraphs if p.strip()]
        if not data_dict["paragraphs"]:
            raise DocumentRenderError("Cover letter must include at least one non-empty paragraph.")

        with tempfile.TemporaryDirectory(prefix="fitpath-letter-") as tmp_dir:
            tmp_path = Path(tmp_dir)
            (tmp_path / "letter_data.json").write_text(
                json.dumps(data_dict, ensure_ascii=False),
                encoding="utf-8",
            )
            typ_file = tmp_path / "cover_letter.typ"
            typ_file.write_text(template_source, encoding="utf-8")

            try:
                pdf_bytes = typst.compile(
                    str(typ_file),
                    root=str(tmp_path),
                    font_paths=self._font_paths,
                )
            except Exception as exc:
                raise DocumentRenderError(
                    f"Typst cover letter compilation error: {exc}"
                ) from exc

            if not isinstance(pdf_bytes, (bytes, bytearray)) or not bytes(pdf_bytes).startswith(
                b"%PDF-"
            ):
                raise DocumentRenderError("Typst produced an invalid PDF output.")
            return bytes(pdf_bytes)
