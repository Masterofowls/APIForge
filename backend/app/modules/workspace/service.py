from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError, not_found
from app.database.models import Base, Collection, SavedRequest
from app.engine.spec import Auth, RequestSpec


def get_or_404[T: Base](session: Session, model: type[T], entity_id: str) -> T:
    entity = session.get(model, entity_id)
    if entity is None:
        raise not_found(model.__name__)
    return entity


def next_collection_position(session: Session, project_id: str) -> int:
    query = select(func.max(Collection.position)).where(Collection.project_id == project_id)
    last = session.scalar(query)
    return 0 if last is None else last + 1


def next_request_position(session: Session, collection_id: str) -> int:
    query = select(func.max(SavedRequest.position)).where(
        SavedRequest.collection_id == collection_id
    )
    last = session.scalar(query)
    return 0 if last is None else last + 1


def move_request(session: Session, request: SavedRequest, position: int) -> None:
    session.flush()
    query = (
        select(SavedRequest)
        .where(
            SavedRequest.collection_id == request.collection_id,
            SavedRequest.id != request.id,
        )
        .order_by(SavedRequest.position)
    )
    ordered = list(session.scalars(query))
    ordered.insert(position, request)
    for index, item in enumerate(ordered):
        item.position = index


def with_parents(paths: list[str]) -> list[str]:
    """Every folder together with those above it, parents first."""
    found: dict[str, None] = {}
    for path in paths:
        parts = path.split("/") if path else []
        for depth in range(1, len(parts) + 1):
            found["/".join(parts[:depth])] = None
    return list(found)


def add_folder(collection: Collection, path: str) -> None:
    folders = with_parents([*(collection.folders or []), path])
    if folders != (collection.folders or []):
        collection.folders = folders


def in_tree_order(collection: Collection) -> list[SavedRequest]:
    """The order of the tree: folders first, as listed, then the requests beside them."""
    folders = with_parents([*(collection.folders or [])])
    result: list[SavedRequest] = []

    def walk(parent: str) -> None:
        for folder in folders:
            if folder.rpartition("/")[0] == parent:
                walk(folder)
        result.extend(i for i in collection.requests if (i.folder or "") == parent)

    walk("")
    # A request in a folder that is not listed still belongs to the collection.
    result.extend(i for i in collection.requests if i not in result)
    return result


def with_collection_auth(spec: RequestSpec, collection: Collection | None) -> RequestSpec:
    if spec.auth.type != "inherit":
        return spec
    auth = Auth.model_validate(collection.auth) if collection and collection.auth else Auth()
    return spec.model_copy(update={"auth": auth})


def resolve_auth(
    session: Session, spec: RequestSpec, project_id: str, collection_id: str | None
) -> RequestSpec:
    if spec.auth.type != "inherit":
        return spec
    # The collection of an open draft may already be deleted.
    collection = session.get(Collection, collection_id) if collection_id else None
    if collection and collection.project_id != project_id:
        raise AppError(409, "project_mismatch", "The collection belongs to another project")
    return with_collection_auth(spec, collection)
