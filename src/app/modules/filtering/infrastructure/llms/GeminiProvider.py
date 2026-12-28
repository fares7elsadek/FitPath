from collections.abc import Callable
import logging
from typing import Any, Literal
from uuid import UUID

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field

from app.config import Settings
from app.modules.filtering.domain.entities.filter_entity import (
    AIModelDataClass,
    FilterProfile,
)
from app.modules.filtering.domain.enums.AIProvider import AIProvider
from app.modules.filtering.domain.services.ai_prompt_builder import (
    AI_PROMPT_VERSION,
    build_batch_prompt,
)
from app.modules.filtering.domain.services.LLMInterface import (
    AIBatchEvaluationResult,
    AIEvaluationVerdict,
    LLMInterface,
    LLMJobEvaluationInput,
    LLMProviderError,
    LLMRateLimitError,
)
from app.modules.jobs.domain.entities.job_entity import FilterDecision
from app.shared.infrastructure.encryption import (
    SecretDecryptionError,
    SecretEncryptionService,
)

logger = logging.getLogger(__name__)


class FitpathyJobVerdictSchema(BaseModel):
    """Minimal OpenAPI-safe schema for Gemini structured output (bounds enforced in Python)."""

    index: int
    # Declared before the verdict so the model evaluates title -> description -> gates first
    title_assessment: str
    job_function: str
    failed_gates: list[int]
    gate_evidence: str
    decision: Literal["relevant", "rejected"]
    match_percentage: int
    reason: str
    strengths: list[str] = Field(default_factory=list)
    concerns: list[str] = Field(default_factory=list)


class GeminiProvider(LLMInterface):
    """Gemini-backed Fitpathy evaluator using structured JSON batch output."""

    def __init__(
        self,
        *,
        encryption_service: SecretEncryptionService,
        client_factory: Callable[[str], Any] | None = None,
    ) -> None:
        self.encryption_service = encryption_service
        self._client_factory: Callable[[str], Any] = client_factory or (
            lambda api_key: genai.Client(api_key=api_key)
        )

    async def evaluate_batch(
        self,
        *,
        ai_model: AIModelDataClass,
        jobs: list[LLMJobEvaluationInput],
        candidate_profile: FilterProfile,
        base_cv_yaml: str | None = None,
    ) -> AIBatchEvaluationResult:
        if not jobs:
            return AIBatchEvaluationResult(
                verdicts={},
                model_id=ai_model.id,
                prompt_version=AI_PROMPT_VERSION,
            )

        model_name = ai_model.model_id.strip()
        if not model_name:
            raise LLMProviderError("Gemini model_id is not configured.", fatal=True)

        try:
            api_key = self.encryption_service.decrypt(ai_model.encrypted_api_key)
        except SecretDecryptionError as exc:
            raise LLMProviderError(str(exc), fatal=True) from exc

        client = self._client_factory(api_key)

        built = build_batch_prompt(
            batch=jobs,
            candidate_profile=candidate_profile,
            base_cv_yaml=base_cv_yaml,
            input_tokens_per_job=ai_model.input_tokens_per_job,
            output_tokens_per_job=ai_model.output_tokens_per_job,
            max_output_tokens_cap=ai_model.max_output_tokens,
            agent_name=ai_model.agent_name,
            approval_min_match_pct=ai_model.approval_min_match_pct,
        )

        config_kwargs: dict[str, Any] = {
            "system_instruction": built.system_instruction,
            "temperature": ai_model.temperature,
            "response_mime_type": "application/json",
            "response_schema": list[FitpathyJobVerdictSchema],
            "max_output_tokens": built.max_output_tokens,
            "automatic_function_calling": types.AutomaticFunctionCallingConfig(disable=True),
        }

        try:
            response = await client.aio.models.generate_content(
                model=model_name,
                contents=built.user_prompt,
                config=types.GenerateContentConfig(**config_kwargs),
            )
        except genai_errors.APIError as exc:
            status_code = getattr(exc, "code", None)
            msg = str(exc)
            if status_code == 429 or "RESOURCE_EXHAUSTED" in msg.upper() or "429" in msg:
                raise LLMRateLimitError(f"Gemini quota/rate limit reached: {msg}") from exc
            is_fatal = status_code in {400, 401, 403, 404}
            raise LLMProviderError(f"Gemini API error: {msg}", fatal=is_fatal) from exc
        except Exception as exc:
            msg = str(exc)
            if "429" in msg or "RESOURCE_EXHAUSTED" in msg.upper():
                raise LLMRateLimitError(f"Gemini quota/rate limit reached: {msg}") from exc
            raise LLMProviderError(f"Gemini request failed: {msg}") from exc

        parsed_items = getattr(response, "parsed", None)
        if not isinstance(parsed_items, list):
            raise LLMProviderError(
                "Gemini returned no structured evaluation list (possible truncation or schema error)."
            )

        verdicts: dict[UUID, AIEvaluationVerdict] = {}
        for raw_item in parsed_items:
            try:
                item = (
                    raw_item
                    if isinstance(raw_item, FitpathyJobVerdictSchema)
                    else FitpathyJobVerdictSchema.model_validate(raw_item)
                )
            except Exception:
                logger.warning("Skipping invalid Fitpathy verdict item from Gemini: %r", raw_item)
                continue

            job_id = built.index_to_job_id.get(item.index)
            if job_id is None:
                logger.warning("Gemini returned unknown batch index %s; ignoring.", item.index)
                continue

            pct = max(0, min(100, int(item.match_percentage)))
            # A failed gate rejects the job even if the model says otherwise
            if item.failed_gates:
                pct = min(pct, 49)
            if not item.failed_gates and item.decision == "relevant" and pct >= ai_model.approval_min_match_pct:
                final_decision = FilterDecision.APPROVED_BY_FITPATHY
            else:
                final_decision = FilterDecision.REJECTED

            cleaned_reason = item.reason.strip() or "Evaluated by Fitpathy."
            if item.failed_gates:
                gates = ", ".join(str(g) for g in item.failed_gates)
                evidence = item.gate_evidence.strip()[:120]
                cleaned_reason = (
                    f"Gate {gates}: {evidence} | {cleaned_reason}"
                    if evidence
                    else f"Gate {gates}: {cleaned_reason}"
                )
            cleaned_reason = cleaned_reason[:400]
            verdicts[job_id] = AIEvaluationVerdict(
                job_id=job_id,
                decision=final_decision,
                match_percentage=pct,
                reason=cleaned_reason,
                strengths=[s.strip()[:160] for s in item.strengths if s.strip()][:4],
                concerns=[c.strip()[:160] for c in item.concerns if c.strip()][:4],
            )

        missing = len(built.index_to_job_id) - len(verdicts)
        if missing > 0:
            logger.warning(
                "Fitpathy batch returned %d/%d verdicts (%d missing; will retry on next sweep).",
                len(verdicts),
                len(built.index_to_job_id),
                missing,
            )

        usage = getattr(response, "usage_metadata", None)
        input_tokens = getattr(usage, "prompt_token_count", None) if usage is not None else None
        output_tokens = (
            getattr(usage, "candidates_token_count", None) if usage is not None else None
        )

        return AIBatchEvaluationResult(
            verdicts=verdicts,
            model_id=ai_model.id,
            prompt_version=built.prompt_version,
            input_tokens=int(input_tokens) if isinstance(input_tokens, int) else None,
            output_tokens=int(output_tokens) if isinstance(output_tokens, int) else None,
        )


class MultiProviderLLM(LLMInterface):
    """Routes Fitpathy batch evaluation calls to the provider matching `ai_model.provider`."""

    def __init__(
        self,
        *,
        providers: dict[AIProvider, LLMInterface],
    ) -> None:
        self._providers = providers

    async def evaluate_batch(
        self,
        *,
        ai_model: AIModelDataClass,
        jobs: list[LLMJobEvaluationInput],
        candidate_profile: FilterProfile,
        base_cv_yaml: str | None = None,
    ) -> AIBatchEvaluationResult:
        provider = self._providers.get(ai_model.provider)
        if provider is None:
            raise LLMProviderError(
                f"AI provider '{ai_model.provider.value}' is not supported yet.",
                fatal=True,
            )
        return await provider.evaluate_batch(
            ai_model=ai_model,
            jobs=jobs,
            candidate_profile=candidate_profile,
            base_cv_yaml=base_cv_yaml,
        )


def build_llm_provider(settings: Settings) -> LLMInterface:
    """Create the multi-provider LLM router backed by the configured encryption key."""
    encryption_service = SecretEncryptionService(settings.encryption_key)
    return MultiProviderLLM(
        providers={
            AIProvider.GEMINI: GeminiProvider(encryption_service=encryption_service),
        }
    )