from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

from sqlalchemy.dialects import postgresql

from app.modules.jobs.domain.entities.job_entity import JobStatus
from app.modules.jobs.infrastructure.models.job_model import JobModel
from app.modules.jobs.infrastructure.repositories.sqlalchemy_job_repository import (
    SqlAlchemyJobRepository,
)


class _FakeResult:
    def __init__(self, rows: list[Any], *, rowcount: int = 0) -> None:
        self._rows = rows
        self.rowcount = rowcount

    def all(self) -> list[Any]:
        return self._rows

    def scalars(self) -> "_FakeResult":
        return self


class _RecordingSession:
    def __init__(
        self,
        responses: list[list[Any]],
        *,
        get_obj: Any = None,
        rowcounts: list[int] | None = None,
    ) -> None:
        self._responses = list(responses)
        self._rowcounts = list(rowcounts) if rowcounts is not None else []
        self._get_obj = get_obj
        self.compiled_sql: list[str] = []

    async def execute(self, stmt: Any, *_args: Any, **_kwargs: Any) -> _FakeResult:
        sql = str(stmt.compile(dialect=postgresql.dialect()))
        self.compiled_sql.append(sql)
        rows = self._responses.pop(0) if self._responses else []
        rowcount = self._rowcounts.pop(0) if self._rowcounts else 0
        return _FakeResult(rows, rowcount=rowcount)

    async def get(self, _model: Any, _ident: Any) -> Any:
        return self._get_obj

    async def flush(self) -> None:
        return None


async def test_load_dedupe_candidates_projects_lightweight_columns_and_skips_desc_for_exact_match() -> None:
    job_id = uuid4()
    posting_id = uuid4()
    source_id = uuid4()
    company_id = uuid4()

    session = _RecordingSession(
        responses=[
            [job_id],  # Phase A: exact match
            [],  # Phase B: fuzzy match
            [
                SimpleNamespace(
                    id=job_id,
                    status=JobStatus.OPEN.value,
                    title_normalized="backend engineer",
                    seniority="senior",
                    employment_type="full_time",
                    location_keys=["city:berlin|DE"],
                    primary_posting_id=posting_id,
                )
            ],
            [
                SimpleNamespace(
                    id=posting_id,
                    canonical_job_id=job_id,
                    source_id=source_id,
                    external_id="ext-1",
                    requisition_id="REQ-1",
                    url_normalized="https://acme.com/jobs/1",
                    locations_parsed=[{"location_key": "city:berlin|DE"}],
                )
            ],
        ]
    )
    repo = SqlAlchemyJobRepository(session)  # type: ignore[arg-type]

    candidates = await repo.load_dedupe_candidates(
        company_id=company_id,
        source_id=source_id,
        url_normalized="https://acme.com/jobs/1",
        requisition_id="REQ-1",
        title_normalized="backend engineer",
        seniority="senior",
        employment_type="full_time",
        filter_by_seniority=True,
    )

    assert len(candidates) == 1
    assert candidates[0].primary_description_text == ""
    # No lazy description query ran because title matched exactly (L4), not L5 fuzzy
    assert len(session.compiled_sql) == 4
    for sql in session.compiled_sql:
        assert "description_html" not in sql
        assert "raw_payload" not in sql
        assert "description_text" not in sql


async def test_load_dedupe_candidates_fetches_truncated_desc_only_for_qualifying_l5_candidate() -> None:
    job_id = uuid4()
    posting_id = uuid4()
    source_id = uuid4()
    company_id = uuid4()

    session = _RecordingSession(
        responses=[
            [],  # Phase A: no exact match
            [job_id],  # Phase B: open fuzzy candidate
            [
                SimpleNamespace(
                    id=job_id,
                    status=JobStatus.OPEN.value,
                    title_normalized="backend software engineer",
                    seniority=None,
                    employment_type="full_time",
                    location_keys=["city:berlin|DE"],
                    primary_posting_id=posting_id,
                )
            ],
            [
                SimpleNamespace(
                    id=posting_id,
                    canonical_job_id=job_id,
                    source_id=source_id,
                    external_id="ext-1",
                    requisition_id=None,
                    url_normalized="https://acme.com/jobs/1",
                    locations_parsed=[{"location_key": "city:berlin|DE"}],
                )
            ],
            [SimpleNamespace(id=posting_id, description_preview="Python FastAPI backend role.")],
        ]
    )
    repo = SqlAlchemyJobRepository(session)  # type: ignore[arg-type]

    candidates = await repo.load_dedupe_candidates(
        company_id=company_id,
        source_id=source_id,
        url_normalized="https://acme.com/jobs/2",
        requisition_id=None,
        title_normalized="backend engineer",
        seniority=None,
        employment_type="full_time",
        fuzzy_title_threshold=92.0,
        filter_by_seniority=True,
    )

    assert len(candidates) == 1
    assert candidates[0].primary_description_text == "Python FastAPI backend role."
    assert len(session.compiled_sql) == 5
    # The linked_rows query (index 3) never touches description_html / raw_payload / description_text
    assert "description_html" not in session.compiled_sql[3]
    assert "raw_payload" not in session.compiled_sql[3]
    assert "description_text" not in session.compiled_sql[3]
    # The lazy description query (index 4) truncates via left(..., 4000)
    assert "left(job_postings.description_text" in session.compiled_sql[4].lower()
    assert "description_html" not in session.compiled_sql[4]
    assert "raw_payload" not in session.compiled_sql[4]


async def test_other_ingestion_queries_avoid_overfetching_blob_columns() -> None:
    now = datetime(2026, 12, 24, 12, 0, tzinfo=UTC)
    source_id = uuid4()
    job_id = uuid4()
    posting_id = uuid4()

    # 1. get_postings_by_source
    s1 = _RecordingSession(
        responses=[
            [
                SimpleNamespace(
                    id=posting_id,
                    source_id=source_id,
                    external_id="ext-1",
                    canonical_job_id=job_id,
                    status=JobStatus.OPEN.value,
                    content_hash="a" * 64,
                    first_seen_at=now,
                    created_at=now,
                    content_changed_at=None,
                )
            ]
        ]
    )
    res_map = await SqlAlchemyJobRepository(s1).get_postings_by_source(source_id, ["ext-1"])  # type: ignore[arg-type]
    assert "ext-1" in res_map
    assert "description_html" not in s1.compiled_sql[0]
    assert "description_text" not in s1.compiled_sql[0]
    assert "raw_payload" not in s1.compiled_sql[0]

    # 2. handle_missing_postings -> single UPDATE ... RETURNING
    s2 = _RecordingSession(responses=[[(JobStatus.CLOSED.value, job_id)]])
    closed_count, affected = await SqlAlchemyJobRepository(s2).handle_missing_postings(  # type: ignore[arg-type]
        source_id, {"ext-1"}, closure_missed_scans=2, now=now
    )
    assert closed_count == 1
    assert affected == [job_id]
    assert s2.compiled_sql[0].lstrip().upper().startswith("UPDATE JOB_POSTINGS")
    assert "description_html" not in s2.compiled_sql[0]
    assert "raw_payload" not in s2.compiled_sql[0]

    # 3. sync_canonical_job -> uses length(description_text), never transfers description blobs
    job_model = JobModel(
        id=job_id,
        title="Old",
        title_normalized="old",
        status=JobStatus.OPEN.value,
        location_keys=[],
        countries=[],
        posting_count=1,
        is_repost=False,
        first_seen_at=now,
        last_seen_at=now,
        filter_decision="pending",
        created_at=now,
        updated_at=now,
    )
    s3 = _RecordingSession(
        responses=[
            [
                SimpleNamespace(
                    id=posting_id,
                    status=JobStatus.OPEN.value,
                    title="Senior Backend Engineer",
                    title_normalized="senior backend engineer",
                    seniority="senior",
                    work_mode="remote",
                    employment_type="full_time",
                    locations_parsed=[{"location_key": "city:berlin|DE", "country_code": "DE"}],
                    salary_min=None,
                    salary_max=None,
                    first_seen_at=now,
                    last_seen_at=now,
                    desc_len=1200,
                )
            ]
        ],
        get_obj=job_model,
    )
    synced = await SqlAlchemyJobRepository(s3).sync_canonical_job(job_id, now)  # type: ignore[arg-type]
    assert synced is not None
    assert synced.primary_posting_id == posting_id
    assert "length(job_postings.description_text)" in s3.compiled_sql[0].lower()
    assert "description_html" not in s3.compiled_sql[0]
    assert "raw_payload" not in s3.compiled_sql[0]


async def test_delete_rejected_jobs_deletes_postings_before_jobs_and_excludes_applied() -> None:
    job_id_1 = uuid4()
    job_id_2 = uuid4()
    source_id = uuid4()

    # 1. Default (all statuses): excludes applied jobs, records tombstones for open
    #    postings, then deletes job_postings before jobs
    s1 = _RecordingSession(
        responses=[[job_id_1, job_id_2], [], [], []],
        rowcounts=[0, 2, 3, 2],
    )
    deleted_jobs, deleted_postings = await SqlAlchemyJobRepository(s1).delete_rejected_jobs()  # type: ignore[arg-type]
    assert (deleted_jobs, deleted_postings) == (2, 3)
    assert len(s1.compiled_sql) == 4
    select_sql = s1.compiled_sql[0].lower()
    assert "jobs.filter_decision" in select_sql
    assert "not (exists" in select_sql
    assert "applications.job_id = jobs.id" in select_sql
    assert "jobs.status" not in select_sql
    tombstone_sql = s1.compiled_sql[1].lower()
    assert tombstone_sql.lstrip().startswith("insert into purged_postings")
    assert "job_postings.canonical_job_id in" in tombstone_sql
    assert "job_postings.status =" in tombstone_sql
    assert "on conflict" in tombstone_sql
    assert s1.compiled_sql[2].lstrip().upper().startswith("DELETE FROM JOB_POSTINGS")
    assert "job_postings.canonical_job_id in" in s1.compiled_sql[2].lower()
    assert s1.compiled_sql[3].lstrip().upper().startswith("DELETE FROM JOBS")

    # 2. Optional status filter (closed only)
    s2 = _RecordingSession(responses=[[job_id_1], [], [], []], rowcounts=[0, 0, 1, 1])
    deleted_jobs_2, deleted_postings_2 = await SqlAlchemyJobRepository(s2).delete_rejected_jobs(  # type: ignore[arg-type]
        status=JobStatus.CLOSED
    )
    assert (deleted_jobs_2, deleted_postings_2) == (1, 1)
    assert "jobs.status =" in s2.compiled_sql[0].lower()

    # 3. Empty result issues no INSERT or DELETE statements
    s3 = _RecordingSession(responses=[[]])
    assert await SqlAlchemyJobRepository(s3).delete_rejected_jobs() == (0, 0)  # type: ignore[arg-type]
    assert len(s3.compiled_sql) == 1

    # 4. Tombstone lookup & prune queries
    s4 = _RecordingSession(responses=[["ext-1"], []], rowcounts=[0, 2])
    repo4 = SqlAlchemyJobRepository(s4)  # type: ignore[arg-type]
    purged = await repo4.get_purged_external_ids(source_id, ["ext-1", "ext-2"])
    assert purged == {"ext-1"}
    assert "from purged_postings" in s4.compiled_sql[0].lower()
    pruned = await repo4.prune_purged_postings(source_id, {"ext-2"})
    assert pruned == 2
    assert s4.compiled_sql[1].lstrip().upper().startswith("DELETE FROM PURGED_POSTINGS")
    assert "not in" in s4.compiled_sql[1].lower()
