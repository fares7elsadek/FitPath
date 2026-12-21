from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True, slots=True)
class FailureSchedule:
    consecutive_failures: int
    next_scan_at: datetime | None
    auto_paused: bool


def compute_failure_schedule(
    *,
    previous_failures: int,
    scan_interval_minutes: int,
    now: datetime,
    max_consecutive_failures: int = 5,
    max_backoff_minutes: int = 10080,
) -> FailureSchedule:
    """Calculate exponential failure backoff and whether to auto-pause a source."""
    new_failures = previous_failures + 1
    if new_failures >= max_consecutive_failures:
        return FailureSchedule(
            consecutive_failures=new_failures,
            next_scan_at=None,
            auto_paused=True,
        )

    multiplier = 2 ** min(new_failures, 5)
    delay_minutes = min(scan_interval_minutes * multiplier, max_backoff_minutes)
    return FailureSchedule(
        consecutive_failures=new_failures,
        next_scan_at=now + timedelta(minutes=delay_minutes),
        auto_paused=False,
    )


def is_anomalous_drop(
    *,
    seen_count: int,
    previous_count: int | None,
    min_previous_count: int = 10,
    drop_ratio: float = 0.30,
) -> bool:
    """Detect sudden collapse in posting counts that suggests API/HTML breakage."""
    if previous_count is None or previous_count < min_previous_count:
        return False
    if seen_count == 0:
        return True
    return seen_count < (previous_count * drop_ratio)
