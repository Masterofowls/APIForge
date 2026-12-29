from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from sqlalchemy import JSON, DateTime, ForeignKey, Index, MetaData, String, Text, TypeDecorator
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def new_id() -> str:
    return uuid4().hex


def utc_now() -> datetime:
    return datetime.now(UTC)


class UtcDateTime(TypeDecorator[datetime]):
    """SQLite drops the time zone, so it is restored on read."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        return value.astimezone(UTC) if value else None

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utc_now)


class Collection(Base):
    __tablename__ = "collections"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    position: Mapped[int] = mapped_column(default=0)
    auth: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))
    color: Mapped[str | None] = mapped_column(String(20))
    # Paths such as "Orders/Admin"; a folder may be empty.
    folders: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True))
    icon: Mapped[str | None] = mapped_column(String(20))
    requests: Mapped[list[SavedRequest]] = relationship(
        order_by="SavedRequest.position", passive_deletes=True, cascade="all, delete-orphan"
    )


class SavedRequest(Base):
    __tablename__ = "requests"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    collection_id: Mapped[str] = mapped_column(
        ForeignKey("collections.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(300))
    folder: Mapped[str | None] = mapped_column(String(600))
    position: Mapped[int] = mapped_column(default=0)
    method: Mapped[str] = mapped_column(String(20))
    spec: Mapped[dict[str, Any]] = mapped_column(JSON)


class Setting(Base):
    """Settings of the program and the cookie jars of projects."""

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON)


class Environment(Base):
    __tablename__ = "environments"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    variables: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)


class StoredFile(Base):
    __tablename__ = "files"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(300))
    content_type: Mapped[str] = mapped_column(String(200))
    size: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utc_now)


class HistoryEntry(Base):
    __tablename__ = "history"
    __table_args__ = (Index("ix_history_project_created", "project_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    request_name: Mapped[str] = mapped_column(String(300), default="")
    source: Mapped[str] = mapped_column(String(10), default="manual")
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utc_now)
    method: Mapped[str] = mapped_column(String(20))
    url: Mapped[str] = mapped_column(Text)
    status_code: Mapped[int | None]
    duration_ms: Mapped[float]
    size: Mapped[int] = mapped_column(default=0)
    error_code: Mapped[str | None] = mapped_column(String(50))
    spec: Mapped[dict[str, Any]] = mapped_column(JSON)
    body_omitted: Mapped[bool] = mapped_column(default=False)


class HistoryResponse(Base):
    """Kept apart from history, so that lists never load bodies."""

    __tablename__ = "history_responses"

    entry_id: Mapped[str] = mapped_column(
        ForeignKey("history.id", ondelete="CASCADE"), primary_key=True
    )
    headers: Mapped[list[list[str]]] = mapped_column(JSON)
    body: Mapped[str] = mapped_column(Text)
    truncated: Mapped[bool] = mapped_column(default=False)


class Run(Base):
    __tablename__ = "runs"
    __table_args__ = (Index("ix_runs_project_started", "project_id", "started_at"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    collection_id: Mapped[str | None] = mapped_column(
        ForeignKey("collections.id", ondelete="SET NULL")
    )
    collection_name: Mapped[str] = mapped_column(String(200))
    environment_name: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20), default="running")
    started_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utc_now)
    duration_ms: Mapped[float] = mapped_column(default=0)
    total: Mapped[int] = mapped_column(default=0)
    passed: Mapped[int] = mapped_column(default=0)
    failed: Mapped[int] = mapped_column(default=0)
    results: Mapped[list[RunResult]] = relationship(
        order_by="RunResult.position", passive_deletes=True, cascade="all, delete-orphan"
    )


class RunResult(Base):
    __tablename__ = "run_results"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    position: Mapped[int]
    request_name: Mapped[str] = mapped_column(String(300))
    method: Mapped[str] = mapped_column(String(20))
    url: Mapped[str] = mapped_column(Text)
    status_code: Mapped[int | None]
    duration_ms: Mapped[float] = mapped_column(default=0)
    passed: Mapped[bool]
    # The data row of the run, counted from 1.
    iteration: Mapped[int | None]
    error: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    assertions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)


class AssistantUsage(Base):
    """Messages of the assistant that a GitHub account has used."""

    __tablename__ = "assistant_usage"

    account: Mapped[str] = mapped_column(String(32), primary_key=True)
    used: Mapped[int] = mapped_column(default=0)
