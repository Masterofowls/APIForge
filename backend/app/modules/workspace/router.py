import threading
from collections.abc import Sequence

from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.errors import AppError
from app.database.models import Collection, Project, SavedRequest
from app.database.session import SessionDep
from app.modules.workspace.schemas import (
    CollectionCreate,
    CollectionOrder,
    CollectionOut,
    CollectionUpdate,
    CopyInput,
    FolderInput,
    FolderRename,
    ProjectInput,
    ProjectOut,
    RequestCreate,
    RequestOrder,
    RequestOut,
    RequestUpdate,
)
from app.modules.workspace.service import (
    add_folder,
    get_or_404,
    move_request,
    next_collection_position,
    next_request_position,
    with_parents,
)

router = APIRouter(tags=["workspace"])
_default_project_lock = threading.Lock()


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(session: SessionDep) -> Sequence[Project]:
    return session.scalars(select(Project).order_by(Project.created_at, Project.id)).all()


@router.post("/projects", response_model=ProjectOut, status_code=201)
def create_project(data: ProjectInput, session: SessionDep) -> Project:
    project = Project(name=data.name)
    session.add(project)
    session.commit()
    return project


@router.post("/projects/default", response_model=ProjectOut)
def get_default_project(data: ProjectInput, session: SessionDep) -> Project:
    """Gives the first project, creating it when there is none, so the app opens ready to use."""
    with _default_project_lock:
        project = session.scalar(select(Project).order_by(Project.created_at, Project.id).limit(1))
        if project is None:
            project = Project(name=data.name)
            session.add(project)
            session.commit()
    return project


@router.patch("/projects/{project_id}", response_model=ProjectOut)
def rename_project(project_id: str, data: ProjectInput, session: SessionDep) -> Project:
    project = get_or_404(session, Project, project_id)
    project.name = data.name
    session.commit()
    return project


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: str, session: SessionDep) -> None:
    session.delete(get_or_404(session, Project, project_id))
    session.commit()


@router.get("/projects/{project_id}/collections", response_model=list[CollectionOut])
def list_collections(project_id: str, session: SessionDep) -> Sequence[Collection]:
    get_or_404(session, Project, project_id)
    query = (
        select(Collection)
        .where(Collection.project_id == project_id)
        .order_by(Collection.position, Collection.id)
        .options(selectinload(Collection.requests))
    )
    return session.scalars(query).all()


@router.post("/collections", response_model=CollectionOut, status_code=201)
def create_collection(data: CollectionCreate, session: SessionDep) -> Collection:
    get_or_404(session, Project, data.project_id)
    collection = Collection(
        project_id=data.project_id,
        name=data.name,
        position=next_collection_position(session, data.project_id),
    )
    session.add(collection)
    session.commit()
    return collection


@router.patch("/collections/{collection_id}", response_model=CollectionOut)
def update_collection(
    collection_id: str, data: CollectionUpdate, session: SessionDep
) -> Collection:
    collection = get_or_404(session, Collection, collection_id)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("name", "") is None:
        del changes["name"]
    for name, value in changes.items():
        setattr(collection, name, value)
    session.commit()
    return collection


@router.post(
    "/collections/{collection_id}/duplicate", response_model=CollectionOut, status_code=201
)
def duplicate_collection(collection_id: str, data: CopyInput, session: SessionDep) -> Collection:
    source = get_or_404(session, Collection, collection_id)
    copy = Collection(
        project_id=source.project_id,
        name=data.name,
        auth=source.auth,
        color=source.color,
        icon=source.icon,
        folders=source.folders,
        position=next_collection_position(session, source.project_id),
        requests=[
            SavedRequest(
                name=i.name, method=i.method, spec=i.spec, position=i.position, folder=i.folder
            )
            for i in source.requests
        ],
    )
    session.add(copy)
    session.commit()
    return copy


@router.put("/projects/{project_id}/collection-order", status_code=204)
def reorder_collections(project_id: str, data: CollectionOrder, session: SessionDep) -> None:
    get_or_404(session, Project, project_id)
    found = session.scalars(select(Collection).where(Collection.project_id == project_id))
    collections = {collection.id: collection for collection in found}
    ids = data.collection_ids
    if len(ids) != len(collections) or set(ids) != collections.keys():
        raise AppError(409, "order_mismatch", "The project has changed")
    for position, collection_id in enumerate(ids):
        collections[collection_id].position = position
    session.commit()


@router.post("/collections/{collection_id}/folders", response_model=CollectionOut)
def create_folder(collection_id: str, data: FolderInput, session: SessionDep) -> Collection:
    collection = get_or_404(session, Collection, collection_id)
    add_folder(collection, data.path)
    session.commit()
    return collection


@router.post("/collections/{collection_id}/folders/rename", response_model=CollectionOut)
def rename_folder(collection_id: str, data: FolderRename, session: SessionDep) -> Collection:
    collection = get_or_404(session, Collection, collection_id)
    old, new = data.old_path, data.new_path
    folders = collection.folders or []
    if old != new and (new in folders or f"{new}/".startswith(f"{old}/")):
        raise AppError(409, "duplicate_folder", "There is such a folder already", {"names": [new]})

    def moved(path: str) -> str:
        return new + path[len(old) :] if path == old or path.startswith(f"{old}/") else path

    collection.folders = with_parents([moved(path) for path in folders])
    for item in collection.requests:
        if item.folder:
            item.folder = moved(item.folder)
    session.commit()
    return collection


@router.post("/collections/{collection_id}/folders/delete", response_model=CollectionOut)
def delete_folder(collection_id: str, data: FolderInput, session: SessionDep) -> Collection:
    """The folder goes with its subfolders and requests."""
    collection = get_or_404(session, Collection, collection_id)

    def inside(path: str) -> bool:
        return path == data.path or path.startswith(f"{data.path}/")

    collection.folders = [path for path in collection.folders or [] if not inside(path)]
    collection.requests = [i for i in collection.requests if not inside(i.folder or "")]
    session.commit()
    return collection


@router.delete("/collections/{collection_id}", status_code=204)
def delete_collection(collection_id: str, session: SessionDep) -> None:
    session.delete(get_or_404(session, Collection, collection_id))
    session.commit()


@router.put("/collections/{collection_id}/order", status_code=204)
def reorder_requests(collection_id: str, data: RequestOrder, session: SessionDep) -> None:
    collection = get_or_404(session, Collection, collection_id)
    requests = {request.id: request for request in collection.requests}
    if len(data.request_ids) != len(requests) or set(data.request_ids) != requests.keys():
        raise AppError(409, "order_mismatch", "The collection has changed")
    for position, request_id in enumerate(data.request_ids):
        requests[request_id].position = position
    session.commit()


@router.post("/requests", response_model=RequestOut, status_code=201)
def create_request(data: RequestCreate, session: SessionDep) -> SavedRequest:
    add_folder(get_or_404(session, Collection, data.collection_id), data.folder)
    request = SavedRequest(
        collection_id=data.collection_id,
        name=data.name,
        method=data.spec.method,
        spec=data.spec.model_dump(),
        folder=data.folder or None,
        position=next_request_position(session, data.collection_id),
    )
    session.add(request)
    session.commit()
    return request


@router.get("/requests/{request_id}", response_model=RequestOut)
def get_request(request_id: str, session: SessionDep) -> SavedRequest:
    return get_or_404(session, SavedRequest, request_id)


@router.patch("/requests/{request_id}", response_model=RequestOut)
def update_request(request_id: str, data: RequestUpdate, session: SessionDep) -> SavedRequest:
    request = get_or_404(session, SavedRequest, request_id)
    if data.collection_id is not None and data.collection_id != request.collection_id:
        source = get_or_404(session, Collection, request.collection_id)
        target = get_or_404(session, Collection, data.collection_id)
        if source.project_id != target.project_id:
            raise AppError(409, "project_mismatch", "The collection belongs to another project")
        request.position = next_request_position(session, target.id)
        request.collection_id = target.id
        # A folder belongs to its collection.
        request.folder = None
    if data.position is not None:
        move_request(session, request, data.position)
    if data.name is not None:
        request.name = data.name
    if data.folder is not None:
        add_folder(get_or_404(session, Collection, request.collection_id), data.folder)
        request.folder = data.folder or None
    if data.spec is not None:
        request.method = data.spec.method
        request.spec = data.spec.model_dump()
    session.commit()
    return request


@router.delete("/requests/{request_id}", status_code=204)
def delete_request(request_id: str, session: SessionDep) -> None:
    session.delete(get_or_404(session, SavedRequest, request_id))
    session.commit()
