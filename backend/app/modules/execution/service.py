import logging

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.database.models import HistoryEntry, HistoryResponse
from app.engine.executor import ExecutionResult
from app.engine.spec import RequestSpec
from app.engine.variables import Variables

logger = logging.getLogger(__name__)

HISTORY_LIMIT = 2000
MAX_STORED_BODY = 256 * 1024
# Responses take most of the space, so only the latest ones are kept for comparison.
RESPONSE_LIMIT = 200


def record_history(
    session: Session,
    *,
    project_id: str,
    request_name: str,
    source: str,
    spec: RequestSpec,
    result: ExecutionResult,
    variables: Variables,
) -> str:
    """Stores the request with its {{placeholders}}, so environment secrets stay out of history."""
    stored = spec.model_dump()
    body_omitted = len(spec.body.text) > MAX_STORED_BODY
    if body_omitted:
        stored["body"]["text"] = ""
    entry = HistoryEntry(
        project_id=project_id,
        request_name=request_name,
        source=source,
        method=result.method,
        url=variables.mask(result.url),
        status_code=None if result.error else result.status_code,
        duration_ms=result.duration_ms,
        size=result.size,
        error_code=result.error["code"] if result.error else None,
        spec=stored,
        body_omitted=body_omitted,
    )
    session.add(entry)
    session.flush()
    if not result.error and result.body_encoding == "text":
        session.add(
            HistoryResponse(
                entry_id=entry.id,
                headers=[[name, variables.mask(value)] for name, value in result.headers],
                body=variables.mask(result.body)[:MAX_STORED_BODY],
                truncated=bool(result.truncated) or len(result.body) > MAX_STORED_BODY,
            )
        )
        session.flush()
    ordered = (
        select(HistoryEntry.id)
        .where(HistoryEntry.project_id == project_id)
        .order_by(HistoryEntry.created_at.desc(), HistoryEntry.id)
        .limit(-1 if session.get_bind().dialect.name == "sqlite" else None)
    )
    old_responses = HistoryResponse.entry_id.in_(ordered.offset(RESPONSE_LIMIT))
    session.execute(delete(HistoryResponse).where(old_responses))
    session.execute(delete(HistoryEntry).where(HistoryEntry.id.in_(ordered.offset(HISTORY_LIMIT))))
    logger.info("Request finished method=%s status=%s", result.method, result.status_code)
    return entry.id
