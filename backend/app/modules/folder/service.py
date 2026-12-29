"""A project as a folder of YAML files that can be kept in Git. Secrets are never written."""

import re
from pathlib import Path
from typing import Any

import yaml
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.models import Collection, Environment, Project, SavedRequest
from app.engine.spec import RequestSpec
from app.modules.backup.service import file_ids
from app.modules.sync.merge import Entities, Entity, kind
from app.modules.sync.snapshot import normalize, read_local, write_local

ROOT = "apiforge"
# The first line of a written file. Only files that start with it are ever removed.
MARK = "# APIForge\n"
MAX_TEXT = 2 * 1024 * 1024
MAX_FILES = 10_000
_RESERVED = re.compile(r"^(con|prn|aux|nul|com\d|lpt\d|collection)(\.|$)")


class _Dumper(yaml.SafeDumper):
    pass


def _text(dumper: yaml.SafeDumper, value: str) -> yaml.Node:
    # Bodies and scripts stay readable, so that a change shows as changed lines.
    return dumper.represent_scalar(
        "tag:yaml.org,2002:str", value, style="|" if "\n" in value else None
    )


_Dumper.add_representer(str, _text)


def _render(data: dict[str, Any]) -> str:
    return MARK + yaml.dump(data, Dumper=_Dumper, allow_unicode=True, sort_keys=False, width=100)


def _slug(name: str, taken: set[str]) -> str:
    base = re.sub(r"[^\w-]+", "-", name.casefold()).strip("-_")[:60] or "item"
    if _RESERVED.match(base):
        base = f"{base}-file"
    slug, number = base, 2
    while slug in taken:
        slug, number = f"{base}-{number}", number + 1
    taken.add(slug)
    return slug


def _invalid(path: str, reason: str) -> AppError:
    return AppError(422, "invalid_folder", f"{path}: {reason}")


def _folder(path: str) -> Path:
    folder = Path(path).expanduser()
    if not folder.is_absolute() or not folder.is_dir():
        raise AppError(422, "no_folder", "Enter the full path of an existing folder")
    return folder


def _own(path: Path) -> bool:
    if path.is_symlink() or not path.is_file():
        return False
    with path.open("rb") as file:
        return file.read(len(MARK) + 1).replace(b"\r\n", b"\n").startswith(MARK.encode())


def _project_entities(session: Session, project_id: str) -> Entities:
    entities = read_local(session, {})
    collections = {
        entity["id"]
        for key, entity in entities.items()
        if kind(key) == "collection" and entity["project_id"] == project_id
    }
    return {
        key: entity
        for key, entity in entities.items()
        if key == f"project:{project_id}"
        or entity.get("project_id") == project_id
        or entity.get("collection_id") in collections
    }


def _without(entity: Entity, *names: str) -> dict[str, Any]:
    return {
        key: value for key, value in entity.items() if key not in names and value not in (None, [])
    }


def _ordered(entities: Entities, kind_: str) -> list[Entity]:
    found = [entity for key, entity in entities.items() if kind(key) == kind_]
    return sorted(found, key=lambda e: (e.get("position", 0), e["name"].casefold(), e["id"]))


def _documents(entities: Entities, project_id: str) -> tuple[dict[str, str], int]:
    """The files by their path inside the folder, and how many attachments are left out."""
    project = entities[f"project:{project_id}"]
    found = {"project.yaml": _render(project)}
    attachments = 0
    names: set[str] = set()
    for environment in _ordered(entities, "environment"):
        path = f"environments/{_slug(environment['name'], names)}.yaml"
        found[path] = _render(_without(environment, "project_id"))
    folders: set[str] = set()
    requests = _ordered(entities, "request")
    for collection in _ordered(entities, "collection"):
        folder = f"collections/{_slug(collection['name'], folders)}"
        found[f"{folder}/collection.yaml"] = _render(_without(collection, "project_id"))
        taken: set[str] = set()
        for request in requests:
            if request["collection_id"] != collection["id"]:
                continue
            spec = RequestSpec.model_validate(request["spec"])
            attachments += len(file_ids(spec))
            short = spec.model_dump(mode="json", exclude_defaults=True)
            data = _without(request, "collection_id", "spec")
            data |= {"method": spec.method, "url": spec.url} | short
            found[f"{folder}/{_slug(request['name'], taken)}.yaml"] = _render(data)
    return found, attachments


def export_folder(session: Session, project_id: str, path: str) -> dict[str, int]:
    root = _folder(path) / ROOT
    documents, attachments = _documents(_project_entities(session, project_id), project_id)
    project_file = root / "project.yaml"
    if _own(project_file) and _load(project_file, root).get("id") != project_id:
        raise AppError(409, "folder_taken", "The folder holds another project")
    for name in documents:
        target = root / name
        if (target.exists() or target.is_symlink()) and not _own(target):
            raise AppError(409, "folder_taken", "The folder has files that APIForge did not write")
    old = [item for item in root.rglob("*.yaml") if _own(item)]
    written = {root / name for name in documents}
    removed = 0
    for item in old:
        if item not in written:
            item.unlink()
            removed += 1
    for name, text in documents.items():
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8", newline="\n")
    for folder in sorted(root.glob("collections/*"), reverse=True):
        if folder.is_dir() and not folder.is_symlink() and not any(folder.iterdir()):
            folder.rmdir()
    return {"written": len(documents), "removed": removed, "attachments": attachments}


def _load(path: Path, root: Path) -> dict[str, Any]:
    name = path.relative_to(root).as_posix()
    if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
        raise _invalid(name, "a link is not followed")
    try:
        if path.stat().st_size > MAX_TEXT:
            raise _invalid(name, "the file is too large")
        data = yaml.safe_load(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, yaml.YAMLError) as exc:
        raise _invalid(name, str(exc)[:300]) from exc
    if not isinstance(data, dict):
        raise _invalid(name, "a mapping is expected")
    return data


def _read(root: Path) -> tuple[str, Entities]:
    if not (root / "project.yaml").is_file():
        raise AppError(422, "no_folder_project", "There is no apiforge/project.yaml here")
    entities: Entities = {}
    count = 0

    def add(kind_: str, path: Path, data: dict[str, Any]) -> str:
        nonlocal count
        count += 1
        name = path.relative_to(root).as_posix()
        if count > MAX_FILES:
            raise _invalid(name, "too many files")
        key = f"{kind_}:{data.get('id')}"
        if key in entities:
            raise _invalid(name, "the same id is in another file")
        try:
            entities[key] = normalize(key, data)
        except ValidationError as exc:
            error = exc.errors()[0]
            where = ".".join(str(part) for part in error["loc"])
            raise _invalid(name, f"{where}: {error['msg']}") from exc
        return entities[key]["id"]

    path = root / "project.yaml"
    project_id = add("project", path, _load(path, root))
    for path in sorted(root.glob("environments/*.yaml")):
        add("environment", path, _load(path, root) | {"project_id": project_id})
    for header in sorted(root.glob("collections/*/collection.yaml")):
        data = _load(header, root) | {"project_id": project_id}
        collection_id = add("collection", header, data)
        for path in sorted(header.parent.glob("*.yaml")):
            if path == header:
                continue
            data = _load(path, root)
            own = {
                key: data.pop(key) for key in ("id", "name", "folder", "position") if key in data
            }
            add("request", path, own | {"collection_id": collection_id, "spec": data})
    return project_id, entities


def _check_owners(session: Session, entities: Entities, project_id: str) -> None:
    """A file must not take over what belongs to another project."""
    tables = {"collection": Collection, "environment": Environment, "request": SavedRequest}
    for key, entity in entities.items():
        table = tables.get(kind(key))
        row = session.get(table, entity["id"]) if table else None
        if row is None:
            continue
        owner = (
            session.get(Collection, row.collection_id).project_id
            if isinstance(row, SavedRequest)
            else row.project_id
        )
        if owner != project_id:
            raise _invalid(entity["name"], "this id belongs to another project")


def import_folder(session: Session, path: str, prune: bool) -> tuple[Project, dict[str, int]]:
    """Adds and updates. Removes what the folder no longer has only when asked to."""
    project_id, entities = _read(_folder(path) / ROOT)
    _check_owners(session, entities, project_id)
    project = session.get(Project, project_id)
    before = _project_entities(session, project_id) if project else {}
    key = f"project:{project_id}"
    if project is None:
        taken = set(session.scalars(select(Project.name)))
        name, number = entities[key]["name"], 2
        while entities[key]["name"] in taken:
            entities[key] = {**entities[key], "name": f"{name[:190]} ({number})"}
            number += 1
    absent = [item for item in before if item not in entities]
    changed = sum(
        1 for item, entity in entities.items() if item != key and before.get(item) != entity
    )
    if not prune:
        # What is not passed as known before is not removed.
        before = {item: entity for item, entity in before.items() if item in entities}
    write_local(session, entities, before, {})
    session.commit()
    result = {"changed": changed, "removed" if prune else "kept": len(absent)}
    return session.get(Project, project_id), result
