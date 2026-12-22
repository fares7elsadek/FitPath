from typing import Protocol
from uuid import UUID

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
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

    async def get_override(self, job_id: UUID) -> JobDecisionOverride | None: ...

    async def get_overrides_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobDecisionOverride]: ...

    async def upsert_override(
        self, override: JobDecisionOverride
    ) -> JobDecisionOverride: ...

    async def delete_override(self, job_id: UUID) -> bool: ...
