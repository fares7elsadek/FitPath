from dataclasses import dataclass
import re

SUPPORTED_PLACEHOLDERS: tuple[str, ...] = (
    "[job_description]",
    "[job_title]",
    "[company_name]",
    "[location]",
    "[work_mode]",
    "[apply_url]",
    "[candidate_name]",
    "[base_cv_yaml]",
)

_PLACEHOLDER_RE = re.compile(
    r"\[(?:job_description|job_title|company_name|location|work_mode|apply_url|candidate_name|base_cv_yaml)\]"
)


@dataclass(frozen=True, slots=True)
class PromptContext:
    job_description: str
    job_title: str
    company_name: str
    location: str = ""
    work_mode: str = ""
    apply_url: str = ""
    candidate_name: str = ""
    base_cv_yaml: str = ""


def render_prompt(template: str, ctx: PromptContext) -> str:
    """Substitute supported ``[placeholder]`` tokens in a single pass.

    Using a single-pass regex ensures that if a job description itself contains
    literal text like ``[company_name]``, it will not be recursively expanded.
    """
    mapping: dict[str, str] = {
        "[job_description]": ctx.job_description or "(No job description provided)",
        "[job_title]": ctx.job_title or "",
        "[company_name]": ctx.company_name or "",
        "[location]": ctx.location or "Not specified",
        "[work_mode]": ctx.work_mode or "Not specified",
        "[apply_url]": ctx.apply_url or "",
        "[candidate_name]": ctx.candidate_name or "",
        "[base_cv_yaml]": ctx.base_cv_yaml or "(Not configured yet)",
    }

    return _PLACEHOLDER_RE.sub(lambda match: mapping[match.group(0)], template)
