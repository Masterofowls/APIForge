from typing import Any

from sqlalchemy.orm import Session

from app.database.models import Setting
from app.engine.network import NetworkSettings


def read_setting(session: Session, key: str) -> Any:
    found = session.get(Setting, key)
    return found.value if found else None


def write_setting(session: Session, key: str, value: Any) -> None:
    session.merge(Setting(key=key, value=value))


def network_settings(session: Session) -> NetworkSettings:
    return NetworkSettings.model_validate(read_setting(session, "network") or {})


def cookie_key(project_id: str) -> str:
    return f"cookies:{project_id}"
