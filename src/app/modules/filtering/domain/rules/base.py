from dataclasses import dataclass
from typing import Any, ClassVar, Protocol

from app.modules.filtering.domain.entities.filter_entity import FilterProfile, RuleResult
from app.modules.filtering.domain.extractors import ExtractedFacts


@dataclass(frozen=True, slots=True)
class JobView:
    title: str
    title_normalized: str
    seniority: str | None
    work_mode: str | None
    employment_type: str | None
    department: str | None
    description_text: str
    locations_parsed: list[dict[str, Any]]
    location_keys: list[str]
    countries: list[str]


class FilterRule(Protocol):
    id: ClassVar[str]

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult: ...
