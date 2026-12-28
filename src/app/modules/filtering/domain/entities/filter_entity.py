from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4

from app.modules.filtering.domain.enums.AIProvider import AIProvider
from app.modules.jobs.domain.entities.job_entity import FilterDecision


class RuleOutcome(StrEnum):
    PASS = "pass"
    REJECT = "reject"
    UNKNOWN = "unknown"
    SKIP = "skip"


class UnknownVisaPolicy(StrEnum):
    NEEDS_REVIEW = "needs_review"
    REJECT = "reject"


@dataclass(frozen=True, slots=True)
class RuleResult:
    rule: str
    outcome: RuleOutcome
    message: str
    evidence: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "rule": self.rule,
            "outcome": self.outcome.value,
            "message": self.message,
            "evidence": self.evidence,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "RuleResult":
        return cls(
            rule=str(data["rule"]),
            outcome=RuleOutcome(str(data["outcome"])),
            message=str(data["message"]),
            evidence=data.get("evidence"),
        )


DEFAULT_ROLE_FAMILIES: list[str] = ["backend", "software_engineering", "platform"]
DEFAULT_EXCLUDED_SENIORITY: list[str] = [
    "senior",
    "staff",
    "principal",
    "lead",
    "manager",
    "director",
    "head_of",
]
DEFAULT_KNOWN_SKILLS: list[str] = ["python", "fastapi", "postgresql", "docker", "sql"]
DEFAULT_KNOWN_LANGUAGES: list[str] = ["english", "arabic"]
DEFAULT_WORK_MODES: list[str] = ["remote", "hybrid", "onsite"]
DEFAULT_RELOCATION_REGIONS: list[str] = ["EU", "UK", "GCC"]
DEFAULT_EXCLUDED_EMPLOYMENT_TYPES: list[str] = ["internship", "part_time"]


@dataclass
class FilterProfile:
    user_id: UUID
    id: UUID = field(default_factory=uuid4)
    home_country_code: str = "EG"
    target_role_families: list[str] = field(default_factory=lambda: list(DEFAULT_ROLE_FAMILIES))
    include_title_keywords: list[str] = field(default_factory=list)
    exclude_title_keywords: list[str] = field(default_factory=list)
    excluded_seniority: list[str] = field(default_factory=lambda: list(DEFAULT_EXCLUDED_SENIORITY))
    years_of_experience: int = 1
    experience_tolerance_years: int = 1
    known_skills: list[str] = field(default_factory=lambda: list(DEFAULT_KNOWN_SKILLS))
    known_languages: list[str] = field(default_factory=lambda: list(DEFAULT_KNOWN_LANGUAGES))
    accepted_work_modes: list[str] = field(default_factory=lambda: list(DEFAULT_WORK_MODES))
    relocation_regions: list[str] = field(default_factory=lambda: list(DEFAULT_RELOCATION_REGIONS))
    excluded_employment_types: list[str] = field(
        default_factory=lambda: list(DEFAULT_EXCLUDED_EMPLOYMENT_TYPES)
    )
    unknown_visa_policy: UnknownVisaPolicy = UnknownVisaPolicy.NEEDS_REVIEW
    respect_remote_scope: bool = True
    candidate_summary: str | None = None
    version: int = 1
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class JobFilterEvaluation:
    job_id: UUID
    user_id: UUID
    decision: FilterDecision
    rule_results: list[RuleResult]
    extracted_facts: dict[str, Any]
    profile_version: int
    rules_version: int
    evaluated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class JobDecisionOverride:
    job_id: UUID
    user_id: UUID
    decision: FilterDecision
    note: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class JobAIEvaluation:
    job_id: UUID
    user_id: UUID
    model_id: UUID
    prompt_version: int
    stage1_decision: FilterDecision
    decision: FilterDecision
    match_percentage: int
    reason: str
    strengths: list[str]
    concerns: list[str]
    profile_version: int
    content_hash: str
    evaluated_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    agent_name: str = "Fitpathy"
    model_name: str = ""


@dataclass
class AIEvaluationBatchLog:
    user_id: UUID
    model_id: UUID
    jobs_count: int
    status: str  # "succeeded" | "rate_limited" | "failed"
    id: UUID = field(default_factory=uuid4)
    input_tokens: int | None = None
    output_tokens: int | None = None
    error_message: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class AIModelDataClass:
    user_id: UUID
    id: UUID = field(default_factory=uuid4)
    agent_name: str = "Fitpathy"
    provider: AIProvider = AIProvider.GEMINI
    model_id: str = ""
    priority: int = 1
    enabled: bool = True

    encrypted_api_key: str = ""

    # Batching configuration
    jobs_batch_size: int = 10
    input_tokens_per_job: int = 700
    output_tokens_per_job: int = 180
    max_input_tokens: int = 16000
    max_output_tokens: int = 4096

    # Generation configuration
    temperature: float = 0.1

    # Evaluation configuration
    approval_min_match_pct: int = 60

    # Rate limiting configuration
    max_batches_per_run: int = 5
    min_seconds_between_requests: int = 20
    max_requests_per_day: int = 400

    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))
