from dataclasses import dataclass
import re
from typing import Any
from uuid import UUID

import yaml

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    UnknownVisaPolicy,
)
from app.modules.filtering.domain.extractors.sections import split_sections
from app.modules.filtering.domain.services.LLMInterface import LLMJobEvaluationInput

# Bump whenever prompt instructions or rubric change meaningfully
AI_PROMPT_VERSION = 1

_WHITESPACE_RE = re.compile(r"\s+")
_PROMPT_OVERHEAD_TOKENS = 1000
_OUTPUT_OVERHEAD_TOKENS = 256
_PER_JOB_CARD_SAFETY_TOKENS = 24
_MAX_CANDIDATE_SUMMARY_CHARS = 2400
_MAX_BASE_CV_SUMMARY_CHARS = 2200


@dataclass(frozen=True, slots=True)
class BuiltAIBatchPrompt:
    system_instruction: str
    user_prompt: str
    index_to_job_id: dict[int, UUID]
    estimated_input_tokens: int
    max_output_tokens: int
    prompt_version: int = AI_PROMPT_VERSION


def estimate_tokens(text: str) -> int:
    """Conservative token estimate (~3.5 chars per token) for safe batch packing."""
    if not text:
        return 0
    return max(1, int(len(text) / 3.5) + 1)


def _collapse_ws(raw: str) -> str:
    return _WHITESPACE_RE.sub(" ", raw).strip()


def _truncate(text: str, max_chars: int) -> str:
    cleaned = text.strip()
    if len(cleaned) <= max_chars:
        return cleaned
    if max_chars <= 3:
        return cleaned[:max_chars]
    return cleaned[: max_chars - 1].rstrip() + "…"


def build_system_instruction(*, agent_name: str = "Fitpathy", approval_min_match_pct: int = 60) -> str:
    return (
        f"You are {agent_name}, a strict, objective technical career-matching AI evaluator.\n"
        "Your task is to evaluate a batch of job postings against a single candidate's profile and CV background.\n\n"
        "EVALUATION RULES:\n"
        "1. Evaluate EVERY job in the batch independently using its integer `index`.\n"
        "2. All jobs passed to you already passed a Stage-1 deterministic hard filter and are either:\n"
        "   - `needs_review`: Stage-1 found an ambiguity (e.g. unclear visa/relocation, remote scope, or role fit). "
        "Carefully read the job details and resolve whether the job is genuinely suitable (`relevant`) or not (`rejected`).\n"
        "   - `relevant`: Stage-1 provisionally passed the job. Perform a strict second-opinion verification to catch "
        "false positives missed by keyword rules (e.g. hidden senior/lead requirements, mismatched primary tech stack, "
        "mandatory local residency/work permit conflicts, mandatory unmentioned spoken language, or misleading title).\n"
        "3. Compute `match_percentage` (integer 0-100) using these calibrated anchors:\n"
        "   - 85-100: Strong fit across role, tech stack, seniority/YoE, and location/work eligibility.\n"
        "   - 70-84: Good fit with minor, realistic gaps (e.g. 1-2 learnable tools or unspecified visa in a relocation region).\n"
        "   - 50-69: Borderline / partial fit.\n"
        "   - 0-49: Poor fit or clear dealbreaker (wrong domain, excessive experience/seniority, work-auth/language blocker).\n"
        f"4. Set `decision` to `relevant` ONLY if the candidate has a realistic chance and `match_percentage >= {approval_min_match_pct}`; "
        "otherwise set `decision` to `rejected`.\n"
        "5. Keep `reason` concise (1-2 factual sentences, max 350 chars), `strengths` up to 4 short phrases, "
        "and `concerns` up to 4 short phrases.\n"
        "6. Return ONLY a JSON array matching the required response schema with exactly one object per input job `index`."
    )


def summarize_base_cv_yaml(
    base_cv_yaml: str | None,
    *,
    max_chars: int = _MAX_BASE_CV_SUMMARY_CHARS,
) -> str:
    """Extract a dense, token-efficient candidate summary from RenderCV v2 YAML."""
    if not base_cv_yaml or not base_cv_yaml.strip():
        return ""

    try:
        parsed = yaml.safe_load(base_cv_yaml)
    except yaml.YAMLError:
        return _truncate(_collapse_ws(base_cv_yaml), max_chars)

    if not isinstance(parsed, dict):
        return ""
    cv = parsed.get("cv")
    if not isinstance(cv, dict):
        return ""

    parts: list[str] = []
    name = cv.get("name")
    location = cv.get("location")
    if name or location:
        header = " | ".join(str(x).strip() for x in (name, location) if x)
        if header:
            parts.append(f"Candidate: {header}")

    sections = cv.get("sections")
    if isinstance(sections, dict):
        for sec_name, entries in sections.items():
            if not entries:
                continue
            sec_label = str(sec_name).replace("_", " ").title()
            if isinstance(entries, list):
                rendered_entries: list[str] = []
                for entry in entries[:6]:
                    if isinstance(entry, str):
                        rendered_entries.append(_collapse_ws(entry))
                    elif isinstance(entry, dict):
                        rendered_entries.append(_summarize_cv_entry(entry))
                compact = "; ".join(e for e in rendered_entries if e)
                if compact:
                    parts.append(f"{sec_label}: {compact}")
            elif isinstance(entries, str):
                parts.append(f"{sec_label}: {_collapse_ws(entries)}")

    return _truncate("\n".join(parts), max_chars)


def _summarize_cv_entry(entry: dict[str, Any]) -> str:
    # Handle RenderCV OneLineEntry (label + details)
    if "label" in entry and "details" in entry:
        return f"{entry['label']}: {_collapse_ws(str(entry['details']))}"

    # Handle Experience / Education / Project entries
    bits: list[str] = []
    for key in ("position", "degree", "name", "area", "company", "institution"):
        val = entry.get(key)
        if val:
            bits.append(_collapse_ws(str(val)))

    start = entry.get("start_date")
    end = entry.get("end_date")
    if start or end:
        bits.append(f"({start or '?'}..{end or 'present'})")

    highlights = entry.get("highlights")
    if isinstance(highlights, list) and highlights:
        top_hl = "; ".join(_truncate(_collapse_ws(str(h)), 140) for h in highlights[:2] if h)
        if top_hl:
            bits.append(f"[{top_hl}]")
    elif entry.get("summary"):
        bits.append(_truncate(_collapse_ws(str(entry["summary"])), 160))

    return " - ".join(bits)


def format_candidate_context(
    profile: FilterProfile,
    *,
    base_cv_yaml: str | None = None,
) -> str:
    max_yoe = profile.years_of_experience + profile.experience_tolerance_years
    visa_policy_desc = (
        "treat unspecified visa/relocation as needing careful judgment"
        if profile.unknown_visa_policy == UnknownVisaPolicy.NEEDS_REVIEW
        else "reject if visa/relocation is not clearly supported outside home country"
    )
    lines = [
        "=== CANDIDATE PROFILE ===",
        f"Home Country: {profile.home_country_code}",
        f"Relocation Regions Accepted: {', '.join(profile.relocation_regions) or 'None'}",
        f"Accepted Work Modes: {', '.join(profile.accepted_work_modes) or 'Any'}",
        f"Respect Remote Geo Restrictions: {'Yes' if profile.respect_remote_scope else 'No'}",
        f"Unknown Visa Policy: {visa_policy_desc}",
        f"Target Role Families: {', '.join(profile.target_role_families) or 'Any'}",
        f"Experience: {profile.years_of_experience} years (max acceptable requirement: ~{max_yoe} years)",
        f"Excluded Seniority Levels: {', '.join(profile.excluded_seniority) or 'None'}",
        f"Excluded Employment Types: {', '.join(profile.excluded_employment_types) or 'None'}",
        f"Known Technical Skills: {', '.join(profile.known_skills) or 'Not specified'}",
        f"Spoken Languages: {', '.join(profile.known_languages) or 'Not specified'}",
    ]
    if profile.include_title_keywords:
        lines.append(f"Preferred Title Keywords: {', '.join(profile.include_title_keywords)}")
    if profile.exclude_title_keywords:
        lines.append(f"Disliked Title Keywords: {', '.join(profile.exclude_title_keywords)}")

    if profile.candidate_summary and profile.candidate_summary.strip():
        lines.append("")
        lines.append("=== CANDIDATE BIO / MINI CV ===")
        lines.append(_truncate(profile.candidate_summary.strip(), _MAX_CANDIDATE_SUMMARY_CHARS))

    cv_summary = summarize_base_cv_yaml(base_cv_yaml)
    if cv_summary:
        lines.append("")
        lines.append("=== CANDIDATE BASE CV SUMMARY ===")
        lines.append(cv_summary)

    return "\n".join(lines)


def _extract_prioritized_description(
    *,
    description_html: str | None,
    description_text: str,
    max_chars: int,
) -> str:
    sections = split_sections(
        description_html=description_html,
        description_text=description_text,
    )
    if sections.has_explicit_sections:
        ordered_parts: list[str] = []
        if sections.requirements:
            ordered_parts.append(f"Requirements: {_collapse_ws(sections.requirements)}")
        if sections.responsibilities:
            ordered_parts.append(f"Responsibilities: {_collapse_ws(sections.responsibilities)}")
        if sections.nice_to_have:
            ordered_parts.append(f"Nice to have: {_collapse_ws(sections.nice_to_have)}")
        if sections.about:
            ordered_parts.append(f"About: {_collapse_ws(sections.about)}")
        combined = "\n".join(ordered_parts)
    else:
        combined = _collapse_ws(description_text or sections.full_text)

    return _truncate(combined, max_chars) if combined else "(No description text provided)"


def format_job_card(
    *,
    index: int,
    item: LLMJobEvaluationInput,
    per_job_input_tokens: int = 700,
) -> str:
    job = item.job_input.job
    posting = item.job_input.primary_posting

    locations = [
        str(loc.get("raw", "")).strip()
        for loc in (posting.locations_raw or [])
        if isinstance(loc, dict) and loc.get("raw")
    ]
    loc_display = " | ".join(locations[:4]) if locations else (", ".join(job.countries) or "Unknown")

    notable_rules = [
        f"{r.rule}={r.outcome.value} ({r.message})"
        for r in item.rule_results
        if r.outcome in {RuleOutcome.UNKNOWN, RuleOutcome.REJECT}
    ]
    facts = item.extracted_facts or {}
    fact_bits: list[str] = []
    if facts.get("min_years") is not None:
        fact_bits.append(f"min_years={facts['min_years']}")
    if facts.get("spoken_languages_required"):
        fact_bits.append(f"spoken_req={','.join(facts['spoken_languages_required'])}")
    if facts.get("visa_positive"):
        fact_bits.append("visa_signal=positive")
    if facts.get("visa_relocation_negative"):
        fact_bits.append("visa_signal=negative")
    if facts.get("remote_scopes"):
        fact_bits.append(f"remote_scopes={','.join(facts['remote_scopes'])}")

    header_lines = [
        f"[JOB #{index}]",
        f"Title: {job.title}",
        f"Company: {item.job_input.company_name or 'Unknown'}",
        f"Locations: {loc_display}",
        f"Work Mode: {job.work_mode or 'unknown'} | Employment: {job.employment_type or 'unknown'} | Seniority: {job.seniority or 'unknown'}",
        f"Stage-1 Decision: {item.stage1_decision.value}",
    ]
    if notable_rules:
        header_lines.append(f"Stage-1 Flags: {'; '.join(notable_rules[:4])}")
    if fact_bits:
        header_lines.append(f"Extracted Facts: {' | '.join(fact_bits)}")

    header_text = "\n".join(header_lines)
    # Reserve remaining token budget of this job for the prioritized job description excerpt
    total_job_chars = max(500, int(per_job_input_tokens * 3.5))
    desc_budget_chars = max(350, total_job_chars - len(header_text) - 32)

    desc_excerpt = _extract_prioritized_description(
        description_html=posting.description_html,
        description_text=posting.description_text,
        max_chars=desc_budget_chars,
    )
    return f"{header_text}\nDescription:\n{desc_excerpt}"


def compute_max_input_tokens(
    *,
    batch_size: int,
    input_tokens_per_job: int,
    max_input_tokens_cap: int,
    fixed_overhead_tokens: int = _PROMPT_OVERHEAD_TOKENS,
) -> int:
    overhead = max(_PROMPT_OVERHEAD_TOKENS, fixed_overhead_tokens)
    return min(
        max_input_tokens_cap,
        overhead + max(1, batch_size) * (input_tokens_per_job + _PER_JOB_CARD_SAFETY_TOKENS),
    )


def compute_max_output_tokens(
    *,
    actual_batch_len: int,
    output_tokens_per_job: int,
    max_output_tokens_cap: int,
) -> int:
    return min(
        max_output_tokens_cap,
        _OUTPUT_OVERHEAD_TOKENS + max(1, actual_batch_len) * output_tokens_per_job,
    )


def pack_job_batches(
    *,
    jobs: list[LLMJobEvaluationInput],
    candidate_profile: FilterProfile,
    base_cv_yaml: str | None = None,
    batch_size: int = 10,
    input_tokens_per_job: int = 700,
    max_input_tokens_cap: int = 16000,
    agent_name: str = "Fitpathy",
    approval_min_match_pct: int = 60,
) -> list[list[LLMJobEvaluationInput]]:
    """Pack jobs into batches obeying both JOBS_BATCH_SIZE and effective max input tokens."""
    if not jobs:
        return []

    system_text = build_system_instruction(
        agent_name=agent_name,
        approval_min_match_pct=approval_min_match_pct,
    )
    candidate_text = format_candidate_context(candidate_profile, base_cv_yaml=base_cv_yaml)
    fixed_tokens = estimate_tokens(system_text) + estimate_tokens(candidate_text) + 40
    max_input = compute_max_input_tokens(
        batch_size=batch_size,
        input_tokens_per_job=input_tokens_per_job,
        max_input_tokens_cap=max_input_tokens_cap,
        fixed_overhead_tokens=fixed_tokens,
    )

    batches: list[list[LLMJobEvaluationInput]] = []
    current_batch: list[LLMJobEvaluationInput] = []
    current_tokens = fixed_tokens

    for item in jobs:
        preview_card = format_job_card(
            index=len(current_batch) + 1,
            item=item,
            per_job_input_tokens=input_tokens_per_job,
        )
        card_tokens = estimate_tokens(preview_card) + 8

        if current_batch and (
            len(current_batch) >= batch_size or current_tokens + card_tokens > max_input
        ):
            batches.append(current_batch)
            current_batch = [item]
            current_tokens = fixed_tokens + card_tokens
        else:
            current_batch.append(item)
            current_tokens += card_tokens

    if current_batch:
        batches.append(current_batch)

    return batches


def build_batch_prompt(
    *,
    batch: list[LLMJobEvaluationInput],
    candidate_profile: FilterProfile,
    base_cv_yaml: str | None = None,
    input_tokens_per_job: int = 700,
    output_tokens_per_job: int = 180,
    max_output_tokens_cap: int = 4096,
    agent_name: str = "Fitpathy",
    approval_min_match_pct: int = 60,
) -> BuiltAIBatchPrompt:
    system_instruction = build_system_instruction(
        agent_name=agent_name,
        approval_min_match_pct=approval_min_match_pct,
    )
    candidate_section = format_candidate_context(candidate_profile, base_cv_yaml=base_cv_yaml)

    index_to_job_id: dict[int, UUID] = {}
    job_cards: list[str] = []
    for idx, item in enumerate(batch, start=1):
        index_to_job_id[idx] = item.job_input.job.id
        job_cards.append(
            format_job_card(
                index=idx,
                item=item,
                per_job_input_tokens=input_tokens_per_job,
            )
        )

    user_prompt = (
        f"{candidate_section}\n\n"
        f"=== JOBS TO EVALUATE ({len(batch)}) ===\n\n"
        + "\n\n---\n\n".join(job_cards)
    )
    est_input = estimate_tokens(system_instruction) + estimate_tokens(user_prompt)
    max_output = compute_max_output_tokens(
        actual_batch_len=len(batch),
        output_tokens_per_job=output_tokens_per_job,
        max_output_tokens_cap=max_output_tokens_cap,
    )
    return BuiltAIBatchPrompt(
        system_instruction=system_instruction,
        user_prompt=user_prompt,
        index_to_job_id=index_to_job_id,
        estimated_input_tokens=est_input,
        max_output_tokens=max_output,
        prompt_version=AI_PROMPT_VERSION,
    )
