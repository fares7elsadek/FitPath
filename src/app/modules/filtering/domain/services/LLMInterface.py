from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from http import HTTPStatus
from typing import Any
from uuid import UUID

from app.modules.filtering.domain.entities.filter_entity import FilterProfile, RuleResult
from app.modules.jobs.domain.entities.job_entity import FilterDecision
from app.modules.jobs.domain.repository.job_repository import JobEvaluationInput
from app.shared.domain.exceptions import AppException


class LLMRateLimitError(AppException):
    """Raised when the upstream LLM provider returns HTTP 429 / quota exhausted."""

    def __init__(self, message: str = "LLM provider rate limit or quota exceeded.") -> None:
        super().__init__(
            message=message,
            status_code=HTTPStatus.TOO_MANY_REQUESTS,
        )


class LLMProviderError(AppException):
    """Raised when the upstream LLM provider fails or returns invalid structured output."""

    def __init__(self, message: str, *, fatal: bool = False) -> None:
        self.fatal = fatal
        super().__init__(
            message=message,
            status_code=HTTPStatus.BAD_GATEWAY,
        )


@dataclass(frozen=True, slots=True)
class LLMJobEvaluationInput:
    """Single canonical job + its Stage-1 deterministic evaluation context for Fitpathy."""

    job_input: JobEvaluationInput
    stage1_decision: FilterDecision
    rule_results: list[RuleResult] = field(default_factory=list)
    extracted_facts: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class AIEvaluationVerdict:
    job_id: UUID
    decision: FilterDecision  # APPROVED_BY_FITPATHY | REJECTED
    match_percentage: int  # 0..100
    reason: str
    strengths: list[str] = field(default_factory=list)
    concerns: list[str] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class AIBatchEvaluationResult:
    verdicts: dict[UUID, AIEvaluationVerdict]
    model_id: str
    prompt_version: int
    input_tokens: int | None = None
    output_tokens: int | None = None


class LLMInterface(ABC):
    """Provider-agnostic contract for Fitpathy batched job evaluations."""

    @abstractmethod
    def set_generation_model(self, model_id: str) -> None: ...

    @abstractmethod
    async def evaluate_batch(
        self,
        *,
        jobs: list[LLMJobEvaluationInput],
        candidate_profile: FilterProfile,
        base_cv_yaml: str | None = None,
    ) -> AIBatchEvaluationResult: ...
