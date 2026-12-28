from datetime import datetime
from typing import Protocol
from uuid import UUID

from app.modules.filtering.domain.entities.filter_entity import (
    AIEvaluationBatchLog,
    AIModelDataClass,
    FilterProfile,
    JobAIEvaluation,
    JobDecisionOverride,
    JobFilterEvaluation,
)


class FilterRepository(Protocol):
    async def get_profile_by_user_id(self, user_id: UUID) -> FilterProfile | None: ...

    async def get_or_create_profile(self, user_id: UUID) -> FilterProfile: ...

    async def update_profile(self, profile: FilterProfile) -> FilterProfile: ...

    async def list_all_profiles(self) -> list[FilterProfile]: ...

    async def upsert_evaluation(self, evaluation: JobFilterEvaluation) -> JobFilterEvaluation: ...

    async def get_evaluation(self, job_id: UUID) -> JobFilterEvaluation | None: ...

    async def get_evaluations_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobFilterEvaluation]: ...

    async def get_override(self, job_id: UUID) -> JobDecisionOverride | None: ...

    async def get_overrides_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobDecisionOverride]: ...

    async def upsert_override(
        self, override: JobDecisionOverride
    ) -> JobDecisionOverride: ...

    async def delete_override(self, job_id: UUID) -> bool: ...

    async def upsert_ai_evaluations(self, evaluations: list[JobAIEvaluation]) -> None: ...

    async def get_ai_evaluation(self, job_id: UUID) -> JobAIEvaluation | None: ...

    async def get_ai_evaluations_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobAIEvaluation]: ...

    async def record_ai_batch(self, log: AIEvaluationBatchLog) -> None: ...

    async def count_ai_batches_since(
        self, since: datetime, user_id: UUID, model_id: UUID
    ) -> int: ...

    async def count_ai_batches_by_model_since(
        self, user_id: UUID, since: datetime
    ) -> dict[UUID, int]: ...

    async def get_latest_ai_batch(self, user_id: UUID) -> AIEvaluationBatchLog | None: ...

    async def is_ai_evaluation_active(self, user_id: UUID) -> bool: ...

    async def get_ai_model(
        self,
        user_id: UUID,
        since: datetime,
        *,
        exclude_model_ids: set[UUID] | None = None,
    ) -> AIModelDataClass | None: ...

    async def list_ai_models(self, user_id: UUID) -> list[AIModelDataClass]: ...

    async def get_ai_model_by_id(
        self, user_id: UUID, model_id: UUID
    ) -> AIModelDataClass | None: ...

    async def create_ai_model(self, ai_model: AIModelDataClass) -> AIModelDataClass: ...

    async def update_ai_model(self, ai_model: AIModelDataClass) -> AIModelDataClass: ...

    async def delete_ai_model(self, user_id: UUID, model_id: UUID) -> bool: ...
