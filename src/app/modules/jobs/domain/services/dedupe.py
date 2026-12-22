from dataclasses import dataclass, field
from uuid import UUID

from rapidfuzz import fuzz

from app.modules.jobs.domain.entities.job_entity import JobPosting, JobStatus


@dataclass(frozen=True, slots=True)
class DedupeCandidate:
    job_id: UUID
    status: JobStatus
    title_normalized: str
    seniority: str | None
    employment_type: str | None
    location_keys: frozenset[str]
    requisition_ids: frozenset[str] = field(default_factory=frozenset)
    urls_normalized: frozenset[str] = field(default_factory=frozenset)
    primary_description_text: str = ""
    # (source_id, external_id, frozenset(location_keys)) for postings already linked to this job
    linked_postings: tuple[tuple[UUID, str, frozenset[str]], ...] = ()


@dataclass(frozen=True, slots=True)
class DedupeMatch:
    canonical_job_id: UUID
    layer: str  # "L2_url" | "L3_requisition_id" | "L4_title_location" | "L5_fuzzy"
    is_repost: bool


def _extract_keys(posting: JobPosting) -> frozenset[str]:
    keys: set[str] = set()
    for item in posting.locations_parsed:
        key = item.get("location_key")
        if isinstance(key, str) and key:
            keys.add(key)
    return frozenset(keys)


def _locations_overlap(keys_a: frozenset[str], keys_b: frozenset[str]) -> bool:
    if not keys_a and not keys_b:
        return True
    if keys_a & keys_b:
        return True
    # Treat two remote-only sets with same scope or both global as overlapping
    remote_a = {k for k in keys_a if k.startswith("remote:")}
    remote_b = {k for k in keys_b if k.startswith("remote:")}
    return bool(
        remote_a and remote_b and ("remote:GLOBAL" in remote_a or "remote:GLOBAL" in remote_b)
    )


def _passes_guards(
    posting: JobPosting,
    posting_keys: frozenset[str],
    candidate: DedupeCandidate,
    blocked_job_ids: set[UUID],
) -> bool:
    if candidate.job_id in blocked_job_ids:
        return False

    # Guard 1: Conflicting requisition IDs never merge
    if (
        posting.requisition_id
        and candidate.requisition_ids
        and posting.requisition_id not in candidate.requisition_ids
    ):
        return False

    # Guard 2: Different seniority levels (e.g. "Senior Backend" vs "Backend") never merge
    if posting.seniority != candidate.seniority:
        return False

    # Guard 3: Different employment types (e.g. full_time vs internship) never merge
    if (
        posting.employment_type
        and candidate.employment_type
        and posting.employment_type != candidate.employment_type
    ):
        return False

    # Guard 4: Same source, different external_id, AND different location set -> distinct regional postings
    for src_id, ext_id, linked_keys in candidate.linked_postings:
        if (
            src_id == posting.source_id
            and ext_id != posting.external_id
            and posting_keys != linked_keys
        ):
            return False

    return True


def _description_similarity(text_a: str, text_b: str) -> float:
    a = " ".join(text_a.lower().split())[:4000]
    b = " ".join(text_b.lower().split())[:4000]
    if not a or not b:
        return 0.0
    return float(fuzz.token_set_ratio(a, b)) / 100.0


def find_duplicate_match(
    posting: JobPosting,
    candidates: list[DedupeCandidate],
    blocked_job_ids: set[UUID] | None = None,
    *,
    fuzzy_title_threshold: float = 92.0,
    fuzzy_desc_threshold: float = 0.85,
) -> DedupeMatch | None:
    """Run layered cross-source/within-company deduplication with safety guards.

    L1 (``source_id + external_id``) is handled earlier by the database unique
    constraint during posting upsert. This function evaluates L2 through L5.
    """
    blocked = blocked_job_ids or set()
    posting_keys = _extract_keys(posting)

    eligible = [
        cand for cand in candidates if _passes_guards(posting, posting_keys, cand, blocked)
    ]
    if not eligible:
        return None

    # L2: Exact normalized URL match
    if posting.url_normalized:
        for cand in eligible:
            if posting.url_normalized in cand.urls_normalized:
                return DedupeMatch(
                    canonical_job_id=cand.job_id,
                    layer="L2_url",
                    is_repost=(cand.status == JobStatus.CLOSED),
                )

    # L3: Exact requisition ID match
    if posting.requisition_id:
        for cand in eligible:
            if posting.requisition_id in cand.requisition_ids:
                return DedupeMatch(
                    canonical_job_id=cand.job_id,
                    layer="L3_requisition_id",
                    is_repost=(cand.status == JobStatus.CLOSED),
                )

    # L4: Exact normalized title + overlapping locations (prefer open over closed)
    open_first = sorted(eligible, key=lambda c: 0 if c.status == JobStatus.OPEN else 1)
    for cand in open_first:
        if cand.title_normalized == posting.title_normalized and _locations_overlap(
            posting_keys, cand.location_keys
        ):
            return DedupeMatch(
                canonical_job_id=cand.job_id,
                layer="L4_title_location",
                is_repost=(cand.status == JobStatus.CLOSED),
            )

    # L5: Fuzzy title + overlapping locations + description similarity (open candidates only)
    best_cand: DedupeCandidate | None = None
    best_score = 0.0
    for cand in open_first:
        if cand.status != JobStatus.OPEN:
            continue
        if not _locations_overlap(posting_keys, cand.location_keys):
            continue
        title_score = float(fuzz.token_set_ratio(posting.title_normalized, cand.title_normalized))
        if title_score < fuzzy_title_threshold:
            continue
        desc_sim = _description_similarity(posting.description_text, cand.primary_description_text)
        if desc_sim < fuzzy_desc_threshold:
            continue
        combined = title_score + desc_sim * 100.0
        if combined > best_score:
            best_score = combined
            best_cand = cand

    if best_cand is not None:
        return DedupeMatch(
            canonical_job_id=best_cand.job_id,
            layer="L5_fuzzy",
            is_repost=False,
        )

    return None


def select_primary_posting(postings: list[JobPosting]) -> JobPosting:
    """Choose the best representative posting for a canonical job.

    Prefers open postings, richer descriptions, salary presence, and earliest discovery.
    """
    return min(
        postings,
        key=lambda p: (
            0 if p.status == JobStatus.OPEN else 1,
            -len(p.description_text or ""),
            0 if p.salary_min is not None or p.salary_max is not None else 1,
            p.first_seen_at,
        ),
    )
