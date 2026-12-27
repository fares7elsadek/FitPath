import logging
from typing import Any, Literal
from uuid import UUID

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field

from app.config import Settings
from app.modules.filtering.domain.entities.filter_entity import FilterProfile
from app.modules.filtering.domain.services.ai_prompt_builder import build_batch_prompt
from app.modules.filtering.domain.services.LLMInterface import (
    AIBatchEvaluationResult,
    AIEvaluationVerdict,
    LLMInterface,
    LLMJobEvaluationInput,
    LLMProviderError,
    LLMRateLimitError,
)
from app.modules.jobs.domain.entities.job_entity import FilterDecision

logger = logging.getLogger(__name__)


class FitpathyJobVerdictSchema(BaseModel):
    """Minimal OpenAPI-safe schema for Gemini structured output (bounds enforced in Python)."""

    index: int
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
        api_key: str,
        model_id: str,
        api_url: str | None = None,
        agent_name: str = "Fitpathy",
        input_tokens_per_job: int = 700,
        output_tokens_per_job: int = 180,
        max_output_tokens_cap: int = 4096,
        temperature: float = 0.1,
        thinking_budget: int | None = None,
        approval_min_match_pct: int = 60,
        client: Any | None = None,
    ) -> None:
        self.api_key = api_key
        self.api_url = api_url
        self.generation_model_id = model_id
        self.agent_name = agent_name
        self.input_tokens_per_job = input_tokens_per_job
        self.output_tokens_per_job = output_tokens_per_job
        self.max_output_tokens_cap = max_output_tokens_cap
        self.temperature = temperature
        self.thinking_budget = thinking_budget
        self.approval_min_match_pct = approval_min_match_pct

        if client is not None:
            self.client = client
        else:
            http_options = types.HttpOptions(base_url=api_url) if api_url else None
            self.client = genai.Client(api_key=api_key, http_options=http_options)

    def set_generation_model(self, model_id: str) -> None:
        self.generation_model_id = model_id

    async def evaluate_batch(
        self,
        *,
        jobs: list[LLMJobEvaluationInput],
        candidate_profile: FilterProfile,
        base_cv_yaml: str | None = None,
    ) -> AIBatchEvaluationResult:
        if not jobs:
            return AIBatchEvaluationResult(
                verdicts={},
                model_id=self.generation_model_id,
                prompt_version=1,
            )

        if not self.generation_model_id:
            raise LLMProviderError("Gemini generation_model_id is not configured.")

        built = build_batch_prompt(
            batch=jobs,
            candidate_profile=candidate_profile,
            base_cv_yaml=base_cv_yaml,
            input_tokens_per_job=self.input_tokens_per_job,
            output_tokens_per_job=self.output_tokens_per_job,
            max_output_tokens_cap=self.max_output_tokens_cap,
            agent_name=self.agent_name,
            approval_min_match_pct=self.approval_min_match_pct,
        )

        config_kwargs: dict[str, Any] = {
            "system_instruction": built.system_instruction,
            "temperature": self.temperature,
            "response_mime_type": "application/json",
            "response_schema": list[FitpathyJobVerdictSchema],
            "max_output_tokens": built.max_output_tokens,
            "automatic_function_calling": types.AutomaticFunctionCallingConfig(disable=True),
        }
        # Numeric thinking_budget is only supported on Gemini 2.5 models (rejected with 400 on Gemini 3+)
        if (
            self.thinking_budget is not None
            and "gemini-2.5" in self.generation_model_id.lower()
        ):
            config_kwargs["thinking_config"] = types.ThinkingConfig(
                thinking_budget=self.thinking_budget
            )

        try:
            response = await self.client.aio.models.generate_content(
                model=self.generation_model_id,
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
            if item.decision == "relevant" and pct >= self.approval_min_match_pct:
                final_decision = FilterDecision.APPROVED_BY_FITPATHY
            else:
                final_decision = FilterDecision.REJECTED

            cleaned_reason = item.reason.strip()[:400] or "Evaluated by Fitpathy."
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
            model_id=self.generation_model_id,
            prompt_version=built.prompt_version,
            input_tokens=int(input_tokens) if isinstance(input_tokens, int) else None,
            output_tokens=int(output_tokens) if isinstance(output_tokens, int) else None,
        )


def build_gemini_provider(settings: Settings) -> GeminiProvider | None:
    """Create a configured GeminiProvider if LLM evaluation is enabled and keyed."""
    if not settings.is_llm_configured:
        return None
    assert settings.llm_api_key is not None
    return GeminiProvider(
        api_key=settings.llm_api_key.get_secret_value().strip(),
        model_id=settings.llm_generation_model_id.strip(),
        api_url=settings.llm_api_url.strip() if settings.llm_api_url else None,
        agent_name=settings.llm_agent_name.strip() or "Fitpathy",
        input_tokens_per_job=settings.llm_input_tokens_per_job,
        output_tokens_per_job=settings.llm_output_tokens_per_job,
        max_output_tokens_cap=settings.llm_max_output_tokens_cap,
        temperature=settings.llm_temperature,
        thinking_budget=settings.llm_thinking_budget,
        approval_min_match_pct=settings.llm_approval_min_match_pct,
    )
