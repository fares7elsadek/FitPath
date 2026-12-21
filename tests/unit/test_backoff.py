from datetime import UTC, datetime, timedelta

from app.modules.sources.domain.services.backoff import (
    compute_failure_schedule,
    is_anomalous_drop,
)


def test_failure_schedule_exponential_backoff_and_auto_pause() -> None:
    now = datetime(2026, 12, 21, 12, 0, 0, tzinfo=UTC)

    s1 = compute_failure_schedule(
        previous_failures=0,
        scan_interval_minutes=60,
        now=now,
        max_consecutive_failures=5,
        max_backoff_minutes=10080,
    )
    assert s1.consecutive_failures == 1
    assert s1.auto_paused is False
    assert s1.next_scan_at == now + timedelta(minutes=120)

    s3 = compute_failure_schedule(
        previous_failures=2,
        scan_interval_minutes=60,
        now=now,
        max_consecutive_failures=5,
        max_backoff_minutes=10080,
    )
    assert s3.consecutive_failures == 3
    assert s3.auto_paused is False
    assert s3.next_scan_at == now + timedelta(minutes=480)

    # Cap respected
    capped = compute_failure_schedule(
        previous_failures=3,
        scan_interval_minutes=1000,
        now=now,
        max_consecutive_failures=5,
        max_backoff_minutes=10080,
    )
    assert capped.next_scan_at == now + timedelta(minutes=10080)

    # 5th failure auto-pauses
    paused = compute_failure_schedule(
        previous_failures=4,
        scan_interval_minutes=60,
        now=now,
        max_consecutive_failures=5,
    )
    assert paused.consecutive_failures == 5
    assert paused.auto_paused is True
    assert paused.next_scan_at is None


def test_is_anomalous_drop() -> None:
    # No baseline or small board -> never flagged as anomalous
    assert is_anomalous_drop(seen_count=0, previous_count=None) is False
    assert is_anomalous_drop(seen_count=0, previous_count=5, min_previous_count=10) is False

    # Large board collapsing to 0 or <30% -> anomalous
    assert is_anomalous_drop(seen_count=0, previous_count=20) is True
    assert is_anomalous_drop(seen_count=5, previous_count=20, drop_ratio=0.30) is True

    # Normal fluctuation -> not anomalous
    assert is_anomalous_drop(seen_count=8, previous_count=20, drop_ratio=0.30) is False
    assert is_anomalous_drop(seen_count=25, previous_count=20, drop_ratio=0.30) is False
