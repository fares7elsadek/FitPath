from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import pytest

from app.modules.applications.domain.entities.application_entity import ApplicationSettings
from app.modules.filtering.application.use_cases.filter_use_cases import FilterService
from app.modules.filtering.domain.entities.filter_entity import (
    AIModelDataClass,
    FilterProfile,
    JobDecisionOverride,
    JobFilterEvaluation,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.enums.AIProvider import AIProvider
from app.modules.filtering.domain.services.ai_prompt_builder import (
    AI_PROMPT_VERSION,
    build_batch_prompt,
    compute_max_input_tokens,
    compute_max_output_tokens,
    pack_job_batches,
    summarize_base_cv_yaml,
)
from app.modules.filtering.domain.services.LLMInterface import (
    AIBatchEvaluationResult,
    AIEvaluationVerdict,
    LLMInterface,
    LLMJobEvaluationInput,
    LLMRateLimitError,
)
from app.modules.filtering.infrastructure.llms.GeminiProvider import (
    FitpathyJobVerdictSchema,
    GeminiProvider,
)
from app.modules.jobs.domain.entities.job_entity import FilterDecision, Job, JobPosting, JobStatus
from app.modules.jobs.domain.repository.job_repository import JobEvaluationInput
from app.shared.infrastructure.encryption import SecretEncryptionService
from tests.api.test_jobs_and_filters_endpoints import FakeFilterRepository, FakeJobRepository
from tests.conftest import (
    TEST_ENCRYPTION_KEY,
    FakeClock,
    FakeUnitOfWork,
    make_test_settings,
)


def _make_llm_item(
    *,
    title: str = "Backend Engineer (Python)",
    company: str = "NavVis",
    stage1_decision: FilterDecision = FilterDecision.NEEDS_REVIEW,
    description_text: str = "Requirements:\n1+ years Python, FastAPI, PostgreSQL.\nResponsibilities:\nBuild APIs.",
) -> LLMJobEvaluationInput:
    job_id = uuid4()
    posting_id = uuid4()
    now = datetime(2026, 12, 27, 12, 0, tzinfo=UTC)
    posting = JobPosting(
        id=posting_id,
        source_id=uuid4(),
        external_id=f"ext-{job_id.hex[:6]}",
        canonical_job_id=job_id,
        title=title,
        title_normalized=title.lower(),
        posting_url=f"https://example.com/{job_id}",
        apply_url=f"https://example.com/{job_id}",
        url_normalized=f"https://example.com/{job_id}",
        content_hash="b" * 64,
        description_text=description_text,
        locations_raw=[{"raw": "Berlin, Germany"}],
        work_mode="hybrid",
        employment_type="full_time",
        first_seen_at=now,
        last_seen_at=now,
    )
    job = Job(
        id=job_id,
        primary_posting_id=posting_id,
        title=title,
        title_normalized=title.lower(),
        work_mode="hybrid",
        employment_type="full_time",
        countries=["DE"],
        status=JobStatus.OPEN,
        filter_decision=stage1_decision,
        first_seen_at=now,
        last_seen_at=now,
    )
    return LLMJobEvaluationInput(
        job_input=JobEvaluationInput(
            job=job,
            primary_posting=posting,
            company_name=company,
        ),
        stage1_decision=stage1_decision,
        rule_results=[
            RuleResult(
                rule="location_and_work_mode",
                outcome=RuleOutcome.UNKNOWN,
                message="Visa sponsorship not mentioned in posting.",
            )
        ],
        extracted_facts={"min_years": 1, "spoken_languages_required": ["english"]},
    )


def _make_ai_model(
    user_id: UUID,
    *,
    enc: SecretEncryptionService,
    model_id: str = "gemini-2.5-flash-lite",
    priority: int = 1,
    enabled: bool = True,
    api_key: str = "AIzaSyTestSecretKey1234",
    jobs_batch_size: int = 10,
    max_batches_per_run: int = 5,
    min_seconds_between_requests: int = 0,
    max_requests_per_day: int = 5,
    approval_min_match_pct: int = 60,
) -> AIModelDataClass:
    return AIModelDataClass(
        user_id=user_id,
        agent_name="Fitpathy",
        provider=AIProvider.GEMINI,
        model_id=model_id,
        priority=priority,
        enabled=enabled,
        encrypted_api_key=enc.encrypt(api_key),
        jobs_batch_size=jobs_batch_size,
        max_batches_per_run=max_batches_per_run,
        min_seconds_between_requests=min_seconds_between_requests,
        max_requests_per_day=max_requests_per_day,
        approval_min_match_pct=approval_min_match_pct,
    )


def test_prompt_builder_includes_candidate_summary_base_cv_and_scales_tokens() -> None:
    profile = FilterProfile(
        user_id=uuid4(),
        candidate_summary="Backend engineer specializing in Python, FastAPI, and PostgreSQL.",
    )
    base_cv_yaml = """
cv:
  name: Fares Elsadek
  location: Cairo, Egypt
  sections:
    experience:
      - company: FitPath
        position: Backend Engineer
        start_date: 2025-01
        end_date: present
        highlights:
          - Built high-throughput FastAPI microservices
"""
    cv_summary = summarize_base_cv_yaml(base_cv_yaml)
    assert "Fares Elsadek" in cv_summary
    assert "FastAPI microservices" in cv_summary

    items = [_make_llm_item(title=f"Backend Role #{i}") for i in range(5)]
    built = build_batch_prompt(
        batch=items,
        candidate_profile=profile,
        base_cv_yaml=base_cv_yaml,
        input_tokens_per_job=700,
        output_tokens_per_job=180,
        max_output_tokens_cap=4096,
    )
    assert "EVALUATE THE TITLE FIRST" in built.system_instruction
    assert "THEN EVALUATE THE DESCRIPTION FOR ROLE-SPECIFIC FIT" in built.system_instruction
    assert "CANDIDATE SCREENING RULES" in built.system_instruction
    assert "Backend engineer specializing in Python" in built.system_instruction
    assert "CANDIDATE BASE CV SUMMARY" in built.user_prompt
    assert "Visa sponsorship not mentioned" in built.user_prompt
    assert len(built.index_to_job_id) == 5
    assert built.max_output_tokens == compute_max_output_tokens(
        actual_batch_len=5,
        output_tokens_per_job=300,
        max_output_tokens_cap=4096,
    )
    assert (
        compute_max_input_tokens(
            batch_size=10, input_tokens_per_job=700, max_input_tokens_cap=16000
        )
        == 8240
    )


def test_pack_job_batches_respects_batch_size_and_token_cap() -> None:
    profile = FilterProfile(user_id=uuid4())
    items = [
        _make_llm_item(
            title=f"Role {i}",
            description_text="Requirements:\n" + ("Python FastAPI PostgreSQL Docker " * 80),
        )
        for i in range(7)
    ]
    # Batch size 3 -> splits 7 into [3, 3, 1]
    batches = pack_job_batches(
        jobs=items,
        candidate_profile=profile,
        batch_size=3,
        input_tokens_per_job=700,
        max_input_tokens_cap=16000,
    )
    assert [len(b) for b in batches] == [3, 3, 1]

    # Tight input token cap forces smaller batches even if batch_size is 10
    tight_batches = pack_job_batches(
        jobs=items[:4],
        candidate_profile=profile,
        batch_size=10,
        input_tokens_per_job=700,
        max_input_tokens_cap=1800,
    )
    assert len(tight_batches) > 1
    assert sum(len(b) for b in tight_batches) == 4


async def test_gemini_provider_decrypts_key_parses_batch_and_handles_429() -> None:
    enc = SecretEncryptionService(TEST_ENCRYPTION_KEY)
    user_id = uuid4()
    profile = FilterProfile(user_id=user_id)
    ai_model = _make_ai_model(
        user_id,
        enc=enc,
        model_id="gemini-2.5-flash-lite",
        api_key="AIzaSyDecryptedPlaintextKey",
        approval_min_match_pct=60,
    )

    item1 = _make_llm_item(title="Strong Python Match")
    item2 = _make_llm_item(title="Borderline Low Score")
    item3 = _make_llm_item(title="Clear Mismatch")
    item4 = _make_llm_item(title="Failed Gate Override")

    captured_calls: list[dict[str, Any]] = []
    seen_api_keys: list[str] = []

    class _FakeModels:
        async def generate_content(self, **kwargs: Any) -> Any:
            captured_calls.append(kwargs)
            return SimpleNamespace(
                parsed=[
                    FitpathyJobVerdictSchema(
                        index=1,
                        title_assessment="Concrete backend Python role matching target specialty",
                        job_function="Backend API development in Python",
                        failed_gates=[],
                        gate_evidence="",
                        decision="relevant",
                        match_percentage=88,
                        reason="Strong Python/FastAPI match.",
                        strengths=["Python", "FastAPI"],
                        concerns=[],
                    ),
                    # Below approval_min_match_pct (60) -> downgraded to REJECTED
                    FitpathyJobVerdictSchema(
                        index=2,
                        title_assessment="Concrete systems role with different primary stack",
                        job_function="Systems programming in Go/Rust",
                        failed_gates=[],
                        gate_evidence="",
                        decision="relevant",
                        match_percentage=45,
                        reason="Weak overlap with core stack.",
                        strengths=[],
                        concerns=["Requires Go/Rust"],
                    ),
                    FitpathyJobVerdictSchema(
                        index=3,
                        title_assessment="Senior backend role above candidate experience",
                        job_function="Senior backend engineering",
                        failed_gates=[3, 4],
                        gate_evidence="6+ years experience, fluent German required",
                        decision="rejected",
                        match_percentage=22,
                        reason="Requires 6+ years and fluent German.",
                        strengths=[],
                        concerns=["6+ YoE", "German C1"],
                    ),
                    # Failed gate forces REJECTED and caps match_percentage <= 49 even if model says relevant
                    FitpathyJobVerdictSchema(
                        index=4,
                        title_assessment="Generic/wrong specialty operations role",
                        job_function="Operations analyst writing scripts",
                        failed_gates=[1],
                        gate_evidence="Day-to-day operations reporting",
                        decision="relevant",
                        match_percentage=82,
                        reason="Uses Python occasionally.",
                        strengths=[],
                        concerns=["Not SWE"],
                    ),
                    # Unknown index -> safely ignored
                    FitpathyJobVerdictSchema(
                        index=99,
                        title_assessment="Unknown",
                        job_function="Unknown",
                        failed_gates=[],
                        gate_evidence="",
                        decision="relevant",
                        match_percentage=99,
                        reason="Hallucinated index.",
                    ),
                ],
                usage_metadata=SimpleNamespace(prompt_token_count=1500, candidates_token_count=320),
            )

    def _fake_client_factory(plain_key: str) -> Any:
        seen_api_keys.append(plain_key)
        return SimpleNamespace(aio=SimpleNamespace(models=_FakeModels()))

    provider = GeminiProvider(
        encryption_service=enc,
        client_factory=_fake_client_factory,
    )

    result = await provider.evaluate_batch(
        ai_model=ai_model,
        jobs=[item1, item2, item3, item4],
        candidate_profile=profile,
    )
    assert seen_api_keys == ["AIzaSyDecryptedPlaintextKey"]
    assert len(captured_calls) == 1
    assert captured_calls[0]["model"] == "gemini-2.5-flash-lite"
    sent_config = captured_calls[0]["config"]
    assert sent_config.automatic_function_calling.disable is True
    assert result.model_id == ai_model.id
    assert result.input_tokens == 1500
    assert result.output_tokens == 320
    assert result.verdicts[item1.job_input.job.id].decision == FilterDecision.APPROVED_BY_FITPATHY
    assert result.verdicts[item1.job_input.job.id].match_percentage == 88
    assert result.verdicts[item2.job_input.job.id].decision == FilterDecision.REJECTED
    assert result.verdicts[item3.job_input.job.id].decision == FilterDecision.REJECTED
    assert result.verdicts[item3.job_input.job.id].match_percentage == 22
    assert "Gate 3, 4:" in result.verdicts[item3.job_input.job.id].reason
    assert result.verdicts[item4.job_input.job.id].decision == FilterDecision.REJECTED
    assert result.verdicts[item4.job_input.job.id].match_percentage == 49
    assert "Gate 1:" in result.verdicts[item4.job_input.job.id].reason

    # 429 RESOURCE_EXHAUSTED raises LLMRateLimitError
    class _RateLimitedModels:
        async def generate_content(self, **kwargs: Any) -> Any:
            raise RuntimeError("429 RESOURCE_EXHAUSTED: Free tier quota exceeded")

    rl_provider = GeminiProvider(
        encryption_service=enc,
        client_factory=lambda _: SimpleNamespace(aio=SimpleNamespace(models=_RateLimitedModels())),
    )
    with pytest.raises(LLMRateLimitError):
        await rl_provider.evaluate_batch(
            ai_model=ai_model,
            jobs=[item1],
            candidate_profile=profile,
        )


class _StubLLMProvider(LLMInterface):
    def __init__(
        self,
        *,
        fail_on_call: int | None = None,
        rate_limit_model_ids: set[UUID] | None = None,
    ) -> None:
        self.calls: list[list[UUID]] = []
        self.models_used: list[UUID] = []
        self.seen_base_cv: list[str | None] = []
        self.fail_on_call = fail_on_call
        self.rate_limit_model_ids = rate_limit_model_ids or set()

    async def evaluate_batch(
        self,
        *,
        ai_model: AIModelDataClass,
        jobs: list[LLMJobEvaluationInput],
        candidate_profile: FilterProfile,
        base_cv_yaml: str | None = None,
    ) -> AIBatchEvaluationResult:
        _ = candidate_profile
        call_num = len(self.calls) + 1
        self.calls.append([j.job_input.job.id for j in jobs])
        self.models_used.append(ai_model.id)
        self.seen_base_cv.append(base_cv_yaml)

        if ai_model.id in self.rate_limit_model_ids:
            raise LLMRateLimitError(f"429 quota exceeded on {ai_model.model_id}")
        if self.fail_on_call is not None and call_num == self.fail_on_call:
            raise LLMRateLimitError("429 quota exceeded")

        verdicts: dict[UUID, AIEvaluationVerdict] = {}
        for item in jobs:
            jid = item.job_input.job.id
            if "Bad" in item.job_input.job.title:
                verdicts[jid] = AIEvaluationVerdict(
                    job_id=jid,
                    decision=FilterDecision.REJECTED,
                    match_percentage=25,
                    reason="Mismatch found by Fitpathy.",
                    concerns=["Wrong stack"],
                )
            else:
                verdicts[jid] = AIEvaluationVerdict(
                    job_id=jid,
                    decision=FilterDecision.APPROVED_BY_FITPATHY,
                    match_percentage=87,
                    reason="Strong role and stack alignment.",
                    strengths=["Python", "FastAPI"],
                )
        return AIBatchEvaluationResult(
            verdicts=verdicts,
            model_id=ai_model.id,
            prompt_version=AI_PROMPT_VERSION,
            input_tokens=900,
            output_tokens=200,
        )


class _FakeAppRepo:
    def __init__(self, base_cv_yaml: str | None) -> None:
        self._base_cv_yaml = base_cv_yaml

    async def get_or_create_settings(
        self, user_id: UUID, *, default_candidate_name: str = ""
    ) -> ApplicationSettings:
        _ = default_candidate_name
        return ApplicationSettings(user_id=user_id, base_cv_yaml=self._base_cv_yaml)


async def test_filter_service_fitpathy_batching_hard_gate_override_and_rate_limit() -> None:
    user_id = uuid4()
    filter_repo = FakeFilterRepository()
    job_repo = FakeJobRepository(filter_repo)
    uow = FakeUnitOfWork()
    clock = FakeClock()
    settings = make_test_settings()
    enc = SecretEncryptionService(settings.encryption_key)

    profile = await filter_repo.get_or_create_profile(user_id)
    profile.candidate_summary = "Python/FastAPI engineer open to EU relocation."

    # Seed 4 jobs: 1 needs_review (good), 1 relevant (bad false-positive), 1 rejected (hard gate), 1 manual override
    j_review, _ = job_repo.seed_job(title="Backend Engineer (Python)", decision=FilterDecision.NEEDS_REVIEW)
    j_rel_bad, _ = job_repo.seed_job(title="Bad Fit Java Architect", decision=FilterDecision.RELEVANT)
    j_hard_rej, _ = job_repo.seed_job(title="Sales Manager", decision=FilterDecision.REJECTED)
    j_manual, _ = job_repo.seed_job(title="Manual Override Role", decision=FilterDecision.RELEVANT)

    for j, dec in [
        (j_review, FilterDecision.NEEDS_REVIEW),
        (j_rel_bad, FilterDecision.RELEVANT),
        (j_hard_rej, FilterDecision.REJECTED),
        (j_manual, FilterDecision.RELEVANT),
    ]:
        await filter_repo.upsert_evaluation(
            JobFilterEvaluation(
                job_id=j.id,
                user_id=user_id,
                decision=dec,
                rule_results=[],
                extracted_facts={},
                profile_version=profile.version,
                rules_version=2,
                evaluated_at=clock.now(),
            )
        )
    await filter_repo.upsert_override(
        JobDecisionOverride(
            job_id=j_manual.id,
            user_id=user_id,
            decision=FilterDecision.RELEVANT,
            note="Referred by friend",
        )
    )

    provider = _StubLLMProvider()
    service = FilterService(
        filter_repo=filter_repo,
        job_repo=job_repo,
        uow=uow,
        clock=clock,
        llm_provider=provider,
        settings=settings,
        app_repo=_FakeAppRepo("cv:\n  name: Fares Elsadek\n"),  # type: ignore[arg-type]
        encryption_service=enc,
    )

    # 0. Without any enabled AI model, Fitpathy must NOT run at all
    empty_summary = await service.evaluate_ai_pending_for_user(user_id)
    assert empty_summary.batches_sent == 0
    assert empty_summary.evaluated_jobs == 0
    assert empty_summary.daily_limit_reached is False
    assert provider.calls == []

    # Add an enabled model and run
    model1 = await filter_repo.create_ai_model(
        _make_ai_model(
            user_id,
            enc=enc,
            priority=1,
            jobs_batch_size=10,
            max_requests_per_day=5,
        )
    )

    summary = await service.evaluate_ai_pending_for_user(user_id)
    assert summary.batches_sent == 1
    assert summary.evaluated_jobs == 2
    assert summary.approved_jobs == 1
    assert summary.rejected_jobs == 1
    assert provider.seen_base_cv == ["cv:\n  name: Fares Elsadek\n"]
    assert provider.models_used == [model1.id]

    # Hard-gated rejected and manual-overridden jobs were NEVER sent to AI
    sent_ids = set(provider.calls[0])
    assert sent_ids == {j_review.id, j_rel_bad.id}
    assert j_hard_rej.id not in sent_ids
    assert j_manual.id not in sent_ids

    # Effective statuses updated accurately
    assert job_repo.jobs[j_review.id].filter_decision == FilterDecision.APPROVED_BY_FITPATHY
    assert job_repo.jobs[j_rel_bad.id].filter_decision == FilterDecision.REJECTED
    assert filter_repo.ai_evaluations[j_review.id].match_percentage == 87
    assert filter_repo.ai_evaluations[j_rel_bad.id].match_percentage == 25

    # Second run finds 0 pending jobs -> 0 API calls spent
    summary2 = await service.evaluate_ai_pending_for_user(user_id)
    assert summary2.batches_sent == 0
    assert len(provider.calls) == 1

    # Rate limit on batch 2 stops cleanly after committing batch 1 when no fallback model exists
    model1.jobs_batch_size = 1
    model1.max_requests_per_day = 10
    j_extra1, _ = job_repo.seed_job(title="Extra Python 1", decision=FilterDecision.NEEDS_REVIEW)
    j_extra2, _ = job_repo.seed_job(title="Extra Python 2", decision=FilterDecision.NEEDS_REVIEW)
    for j in (j_extra1, j_extra2):
        await filter_repo.upsert_evaluation(
            JobFilterEvaluation(
                job_id=j.id,
                user_id=user_id,
                decision=FilterDecision.NEEDS_REVIEW,
                rule_results=[],
                extracted_facts={},
                profile_version=profile.version,
                rules_version=2,
                evaluated_at=clock.now(),
            )
        )

    rl_provider = _StubLLMProvider(fail_on_call=2)
    rl_service = FilterService(
        filter_repo=filter_repo,
        job_repo=job_repo,
        uow=uow,
        clock=clock,
        llm_provider=rl_provider,
        settings=settings,
        encryption_service=enc,
    )
    rl_summary = await rl_service.evaluate_ai_pending_for_user(user_id)
    assert rl_summary.rate_limited is True
    assert rl_summary.batches_sent == 1
    assert rl_summary.evaluated_jobs == 1


async def test_multi_model_priority_daily_quota_and_429_rollover() -> None:
    user_id = uuid4()
    filter_repo = FakeFilterRepository()
    job_repo = FakeJobRepository(filter_repo)
    uow = FakeUnitOfWork()
    clock = FakeClock()
    settings = make_test_settings()
    enc = SecretEncryptionService(settings.encryption_key)

    profile = await filter_repo.get_or_create_profile(user_id)

    # Seed 3 pending jobs with batch_size=1 so each job takes 1 batch
    jobs = [
        job_repo.seed_job(title=f"Python Engineer #{i}", decision=FilterDecision.NEEDS_REVIEW)[0]
        for i in range(3)
    ]
    for j in jobs:
        await filter_repo.upsert_evaluation(
            JobFilterEvaluation(
                job_id=j.id,
                user_id=user_id,
                decision=FilterDecision.NEEDS_REVIEW,
                rule_results=[],
                extracted_facts={},
                profile_version=profile.version,
                rules_version=2,
                evaluated_at=clock.now(),
            )
        )

    # Priority 1: disabled (must be skipped)
    m_disabled = await filter_repo.create_ai_model(
        _make_ai_model(
            user_id,
            enc=enc,
            model_id="gemini-disabled",
            priority=1,
            enabled=False,
            jobs_batch_size=1,
            max_requests_per_day=5,
        )
    )
    # Priority 2: enabled, daily limit = 1
    m_primary = await filter_repo.create_ai_model(
        _make_ai_model(
            user_id,
            enc=enc,
            model_id="gemini-2.5-flash-lite",
            priority=2,
            enabled=True,
            jobs_batch_size=1,
            max_requests_per_day=1,
            max_batches_per_run=5,
        )
    )
    # Priority 3: enabled, hits 429
    m_rate_limited = await filter_repo.create_ai_model(
        _make_ai_model(
            user_id,
            enc=enc,
            model_id="gemini-2.5-flash",
            priority=3,
            enabled=True,
            jobs_batch_size=1,
            max_requests_per_day=2,
            max_batches_per_run=5,
        )
    )
    # Priority 4: enabled fallback, daily limit = 2
    m_fallback = await filter_repo.create_ai_model(
        _make_ai_model(
            user_id,
            enc=enc,
            model_id="gemini-2.0-flash",
            priority=4,
            enabled=True,
            jobs_batch_size=1,
            max_requests_per_day=2,
            max_batches_per_run=5,
        )
    )

    provider = _StubLLMProvider(rate_limit_model_ids={m_rate_limited.id})
    service = FilterService(
        filter_repo=filter_repo,
        job_repo=job_repo,
        uow=uow,
        clock=clock,
        llm_provider=provider,
        settings=settings,
        encryption_service=enc,
    )

    summary = await service.evaluate_ai_pending_for_user(user_id)
    assert summary.evaluated_jobs == 3
    assert summary.batches_sent == 3
    assert summary.remaining_pending == 0
    assert summary.rate_limited is False  # Fallback succeeded after m_rate_limited hit 429

    # Execution sequence:
    # 1. m_disabled skipped
    # 2. m_primary runs 1 batch (hits daily cap = 1)
    # 3. m_rate_limited attempted -> 429 -> rolled over
    # 4. m_fallback handles the remaining 2 batches
    assert m_disabled.id not in provider.models_used
    assert provider.models_used == [
        m_primary.id,
        m_rate_limited.id,
        m_fallback.id,
        m_fallback.id,
    ]

    # Now both m_primary (1/1) and m_fallback (2/2) are at capacity; m_rate_limited has 1/2.
    # Exhaust m_rate_limited too and verify next run refuses to execute.
    j_extra, _ = job_repo.seed_job(title="Extra Python", decision=FilterDecision.NEEDS_REVIEW)
    await filter_repo.upsert_evaluation(
        JobFilterEvaluation(
            job_id=j_extra.id,
            user_id=user_id,
            decision=FilterDecision.NEEDS_REVIEW,
            rule_results=[],
            extracted_facts={},
            profile_version=profile.version,
            rules_version=2,
            evaluated_at=clock.now(),
        )
    )
    m_rate_limited.max_requests_per_day = 1  # already has 1 batch logged
    exhausted_summary = await service.evaluate_ai_pending_for_user(user_id)
    assert exhausted_summary.batches_sent == 0
    assert exhausted_summary.evaluated_jobs == 0
    assert exhausted_summary.daily_limit_reached is True
