"""The chat about the program. The free messages are limited for each GitHub account."""

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.models import AssistantUsage

MESSAGE_LIMIT = 10
# Older messages are not sent again: they cost tokens.
HISTORY = 6


def used(session: Session, account: str) -> int:
    row = session.get(AssistantUsage, account)
    return row.used if row else 0


def reserve(session: Session, account: str) -> None:
    """Takes one message before it is sent, so two quick sends cannot pass the limit."""
    if session.get(AssistantUsage, account) is None:
        try:
            session.add(AssistantUsage(account=account, used=0))
            session.commit()
        except IntegrityError:
            session.rollback()
    taken = session.execute(
        update(AssistantUsage)
        .where(AssistantUsage.account == account, AssistantUsage.used < MESSAGE_LIMIT)
        .values(used=AssistantUsage.used + 1)
    )
    session.commit()
    if not taken.rowcount:
        raise AppError(403, "assistant_limit", "The free messages are used up")


def give_back(session: Session, account: str) -> None:
    """A message that got no answer does not count."""
    session.execute(
        update(AssistantUsage)
        .where(AssistantUsage.account == account, AssistantUsage.used > 0)
        .values(used=AssistantUsage.used - 1)
    )
    session.commit()
