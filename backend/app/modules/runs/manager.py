import logging
import threading
import time
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import update
from sqlalchemy.orm import Session, sessionmaker

from app.core.errors import AppError
from app.database.models import Run, RunResult
from app.engine.executor import ExecutionResult, execute
from app.engine.spec import RequestSpec
from app.engine.variables import Variables
from app.modules.execution.service import record_history
from app.modules.files.service import file_lookup

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RunItem:
    name: str
    spec: RequestSpec


class RunManager:
    """Runs collections in background threads, one request at a time."""

    def __init__(self, session_factory: sessionmaker[Session], files_dir: Path) -> None:
        self._session_factory = session_factory
        self._find_file = file_lookup(session_factory, files_dir)
        self._active: dict[str, tuple[threading.Thread, threading.Event]] = {}
        self._lock = threading.Lock()

    def mark_interrupted(self) -> None:
        with self._session_factory() as session:
            session.execute(update(Run).where(Run.status == "running").values(status="interrupted"))
            session.commit()

    def start(self, run_id: str, project_id: str, items: list[RunItem], env: Variables) -> None:
        cancelled = threading.Event()
        thread = threading.Thread(
            target=self._run, args=(run_id, project_id, items, env, cancelled), daemon=True
        )
        with self._lock:
            self._active[run_id] = (thread, cancelled)
        thread.start()

    def cancel(self, run_id: str) -> None:
        with self._lock:
            active = self._active.get(run_id)
        if active:
            active[1].set()

    def shutdown(self) -> None:
        with self._lock:
            active = list(self._active.values())
        for _, cancelled in active:
            cancelled.set()
        for thread, _ in active:
            thread.join(timeout=1)

    def _run(
        self,
        run_id: str,
        project_id: str,
        items: list[RunItem],
        variables: Variables,
        cancelled: threading.Event,
    ) -> None:
        started = time.perf_counter()
        status = "interrupted"
        try:
            failed = 0
            for position, item in enumerate(items):
                if cancelled.is_set():
                    break
                passed = self._run_item(run_id, project_id, position, item, variables)
                if passed is None:
                    return
                failed += not passed
            status = "cancelled" if cancelled.is_set() else "failed" if failed else "passed"
        except Exception:
            logger.exception("Run %s stopped unexpectedly", run_id)
        finally:
            self._finish(run_id, status, (time.perf_counter() - started) * 1000)

    def _run_item(
        self, run_id: str, project_id: str, position: int, item: RunItem, variables: Variables
    ) -> bool | None:
        """Returns None when the run was deleted while it was in progress."""
        try:
            result = execute(item.spec, variables, self._find_file)
        except AppError as exc:
            result = ExecutionResult(method=item.spec.method, url=item.spec.url)
            result.error = {"code": exc.code, "message": exc.message}
            if names := exc.details.get("names"):
                result.error["names"] = ", ".join(names)
        with self._session_factory() as session:
            run = session.get(Run, run_id)
            if run is None:
                return None
            session.add(
                RunResult(
                    run_id=run_id,
                    position=position,
                    request_name=item.name,
                    method=result.method,
                    url=variables.mask(result.url),
                    status_code=result.status_code or None,
                    duration_ms=result.duration_ms,
                    passed=result.passed,
                    error=result.error,
                    assertions=[assertion.model_dump() for assertion in result.assertions],
                )
            )
            run.passed += result.passed
            run.failed += not result.passed
            record_history(
                session,
                project_id=project_id,
                request_name=item.name,
                source="run",
                spec=item.spec,
                result=result,
                variables=variables,
            )
            session.commit()
        return result.passed

    def _finish(self, run_id: str, status: str, duration_ms: float) -> None:
        with self._lock:
            self._active.pop(run_id, None)
        with self._session_factory() as session:
            run = session.get(Run, run_id)
            if run is not None:
                run.status = status
                run.duration_ms = round(duration_ms, 1)
                session.commit()
