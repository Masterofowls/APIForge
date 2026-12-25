from collections import Counter
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from app.database.models import HistoryEntry, Project, Run
from app.database.session import SessionDep
from app.modules.runs.router import RunSummary
from app.modules.workspace.service import get_or_404

DAYS = 14
RECENT_RUNS = 6

router = APIRouter(tags=["dashboard"])


class DayStats(BaseModel):
    date: date
    succeeded: int
    failed: int
    average_ms: float | None


class DashboardOut(BaseModel):
    requests: int
    succeeded: int
    average_ms: float | None
    runs: int
    runs_passed: int
    days: list[DayStats]
    recent_runs: list[RunSummary]


@router.get("/projects/{project_id}/dashboard")
def get_dashboard(project_id: str, session: SessionDep) -> DashboardOut:
    get_or_404(session, Project, project_id)
    # Days follow the clock of the computer that runs the backend.
    today = datetime.now().astimezone()
    first_day = today.date() - timedelta(days=DAYS - 1)
    since = datetime.combine(first_day, datetime.min.time()).astimezone().astimezone(UTC)

    succeeded: Counter[date] = Counter()
    failed: Counter[date] = Counter()
    durations: dict[date, list[float]] = {}
    history = session.execute(
        select(HistoryEntry.created_at, HistoryEntry.status_code, HistoryEntry.duration_ms).where(
            HistoryEntry.project_id == project_id, HistoryEntry.created_at >= since
        )
    )
    for created_at, status_code, duration_ms in history:
        day = created_at.astimezone().date()
        if status_code is None:
            failed[day] += 1
            continue
        (succeeded if status_code < 400 else failed)[day] += 1
        durations.setdefault(day, []).append(duration_ms)

    runs = session.scalars(
        select(Run)
        .where(Run.project_id == project_id, Run.started_at >= since)
        .order_by(Run.started_at.desc(), Run.id)
    ).all()
    finished = [run for run in runs if run.status in ("passed", "failed")]
    every_duration = [value for values in durations.values() for value in values]
    return DashboardOut(
        requests=succeeded.total() + failed.total(),
        succeeded=succeeded.total(),
        average_ms=_average(every_duration),
        runs=len(finished),
        runs_passed=sum(run.status == "passed" for run in finished),
        days=[
            DayStats(
                date=day,
                succeeded=succeeded[day],
                failed=failed[day],
                average_ms=_average(durations.get(day, [])),
            )
            for day in (first_day + timedelta(days=offset) for offset in range(DAYS))
        ],
        recent_runs=[RunSummary.model_validate(run) for run in runs[:RECENT_RUNS]],
    )


def _average(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 1) if values else None
