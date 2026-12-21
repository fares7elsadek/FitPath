from dataclasses import dataclass
from typing import Protocol

from app.modules.sources.domain.entities.posting_dto import (
    NormalizedPosting,
    RawPosting,
)
from app.modules.sources.domain.entities.source_entity import JobSource


@dataclass(frozen=True, slots=True)
class IngestionSummary:
    seen: int = 0
    new: int = 0
    updated: int = 0
    closed: int = 0


class PostingIngestionSink(Protocol):
    """Downstream boundary handed normalized postings after a complete scan.

    Milestone 2 uses NoopStatsSink; Milestone 3 plugs in canonical jobs + dedupe.
    """

    async def ingest(
        self,
        source: JobSource,
        postings: list[tuple[RawPosting, NormalizedPosting]],
        *,
        is_complete: bool,
    ) -> IngestionSummary: ...


class NoopStatsSink:
    async def ingest(
        self,
        source: JobSource,
        postings: list[tuple[RawPosting, NormalizedPosting]],
        *,
        is_complete: bool,
    ) -> IngestionSummary:
        return IngestionSummary(seen=len(postings))
