from typing import Any

from fastapi import APIRouter

from app.database.models import Collection
from app.database.session import SessionDep
from app.engine.spec import Auth, RequestSpec
from app.modules.postman.converter import build_collection
from app.modules.workspace.service import get_or_404, in_tree_order, with_parents

router = APIRouter(tags=["postman"])


@router.get("/collections/{collection_id}/export/postman")
def export_postman(collection_id: str, session: SessionDep) -> dict[str, Any]:
    collection = get_or_404(session, Collection, collection_id)
    ordered = in_tree_order(collection)
    requests = [(i.name, RequestSpec.model_validate(i.spec)) for i in ordered]
    folder_of = {index: item.folder for index, item in enumerate(ordered) if item.folder}
    auth = Auth.model_validate(collection.auth) if collection.auth else None
    return build_collection(
        collection.name, requests, auth, with_parents(collection.folders or []), folder_of
    )
