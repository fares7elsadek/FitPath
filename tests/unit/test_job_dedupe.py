from uuid import uuid4

from app.modules.jobs.domain.entities.job_entity import JobPosting, JobStatus
from app.modules.jobs.domain.services.dedupe import DedupeCandidate, find_duplicate_match


def _make_posting(
    *,
    title_normalized: str = "backend engineer",
    seniority: str | None = None,
    employment_type: str | None = "full_time",
    location_keys: list[str] | None = None,
    url_normalized: str = "https://boards.greenhouse.io/acme/jobs/1",
    requisition_id: str | None = None,
    description_text: str = "Build scalable Python APIs with FastAPI and PostgreSQL.",
    source_id=None,
    external_id: str = "ext-1",
) -> JobPosting:
    keys = location_keys if location_keys is not None else ["city:berlin|DE"]
    return JobPosting(
        source_id=source_id or uuid4(),
        external_id=external_id,
        title=title_normalized.title(),
        title_normalized=title_normalized,
        seniority=seniority,
        employment_type=employment_type,
        locations_parsed=[{"location_key": k} for k in keys],
        posting_url=url_normalized,
        apply_url=url_normalized,
        url_normalized=url_normalized,
        requisition_id=requisition_id,
        description_text=description_text,
        content_hash="a" * 64,
    )


def test_dedupe_l2_url_and_l3_requisition_id() -> None:
    job_id = uuid4()
    cand = DedupeCandidate(
        job_id=job_id,
        status=JobStatus.OPEN,
        title_normalized="backend engineer",
        seniority=None,
        employment_type="full_time",
        location_keys=frozenset({"city:berlin|DE"}),
        requisition_ids=frozenset({"REQ-42"}),
        urls_normalized=frozenset({"https://acme.com/jobs/42"}),
    )

    # L2 URL match
    p_url = _make_posting(url_normalized="https://acme.com/jobs/42")
    m_url = find_duplicate_match(p_url, [cand])
    assert m_url is not None and m_url.layer == "L2_url" and m_url.canonical_job_id == job_id

    # L3 Requisition ID match
    p_req = _make_posting(
        url_normalized="https://jobs.lever.co/acme/other",
        requisition_id="REQ-42",
    )
    m_req = find_duplicate_match(p_req, [cand])
    assert m_req is not None and m_req.layer == "L3_requisition_id"


def test_dedupe_l4_title_location_and_repost_flag() -> None:
    job_id = uuid4()
    closed_cand = DedupeCandidate(
        job_id=job_id,
        status=JobStatus.CLOSED,
        title_normalized="backend engineer",
        seniority=None,
        employment_type="full_time",
        location_keys=frozenset({"city:berlin|DE"}),
    )
    posting = _make_posting(title_normalized="backend engineer", location_keys=["city:berlin|DE"])
    match = find_duplicate_match(posting, [closed_cand])
    assert match is not None
    assert match.layer == "L4_title_location"
    assert match.is_repost is True


def test_dedupe_l5_fuzzy_requires_high_title_and_description_similarity() -> None:
    job_id = uuid4()
    desc = "We are looking for a Backend Engineer to build microservices using Python, FastAPI, PostgreSQL, and Docker."
    cand = DedupeCandidate(
        job_id=job_id,
        status=JobStatus.OPEN,
        title_normalized="backend software engineer",
        seniority=None,
        employment_type="full_time",
        location_keys=frozenset({"city:berlin|DE"}),
        primary_description_text=desc,
    )

    similar = _make_posting(
        title_normalized="backend engineer",
        location_keys=["city:berlin|DE"],
        description_text=desc + " Join our Berlin team!",
    )
    m = find_duplicate_match(similar, [cand])
    assert m is not None and m.layer == "L5_fuzzy"

    different_desc = _make_posting(
        title_normalized="backend engineer",
        location_keys=["city:berlin|DE"],
        description_text="Completely unrelated mobile Android Kotlin role building consumer cameras.",
    )
    assert find_duplicate_match(different_desc, [cand]) is None


def test_dedupe_guards_prevent_wrong_merges() -> None:
    job_id = uuid4()
    src_id = uuid4()
    cand = DedupeCandidate(
        job_id=job_id,
        status=JobStatus.OPEN,
        title_normalized="backend engineer",
        seniority=None,
        employment_type="full_time",
        location_keys=frozenset({"city:berlin|DE"}),
        requisition_ids=frozenset({"REQ-1"}),
        linked_postings=((src_id, "ext-1", frozenset({"city:berlin|DE"})),),
    )

    # Guard 1: Conflicting requisition_id
    assert find_duplicate_match(_make_posting(requisition_id="REQ-2"), [cand]) is None

    # Guard 2: Different seniority ("Senior Backend Engineer" vs "Backend Engineer")
    assert find_duplicate_match(_make_posting(seniority="senior"), [cand]) is None

    # Guard 3: Different employment type
    assert find_duplicate_match(_make_posting(employment_type="internship"), [cand]) is None

    # Guard 4: Same source, different external_id, different location set
    assert (
        find_duplicate_match(
            _make_posting(
                source_id=src_id,
                external_id="ext-2",
                location_keys=["city:berlin|DE", "city:munich|DE"],
            ),
            [cand],
        )
        is None
    )

    # Unmerge block list
    assert find_duplicate_match(_make_posting(), [cand], blocked_job_ids={job_id}) is None
