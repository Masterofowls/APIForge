"""Three-way merge of two copies of the data against what they last agreed on.

An entity is a plain dict under the key `kind:id`. Only the hashes of the last
agreed state are kept. A deletion is believed only when the other side left a
mark of it: an entity that is merely missing, for example because two computers
wrote the shared copy at once, is put back instead of being lost.
"""

import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

Entity = dict[str, Any]
Entities = dict[str, Entity]

# The key of the entity that a kind lives in.
PARENTS = {
    "collection": ("project", "project_id"),
    "environment": ("project", "project_id"),
    "request": ("collection", "collection_id"),
}
# A second version of a container would be empty, so only these get a copy.
COPIED = ("request", "environment")


@dataclass
class Merged:
    entities: Entities = field(default_factory=dict)
    deleted: set[str] = field(default_factory=set)
    conflicts: int = 0


def kind(key: str) -> str:
    return key.partition(":")[0]


def digest(entity: Entity) -> str:
    text = json.dumps(entity, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


def merge(
    base: dict[str, str],
    local: Entities,
    remote: Entities,
    deleted: set[str],
    new_id: Callable[[], str],
) -> Merged:
    result = Merged(deleted=set(deleted))
    for key in local.keys() | remote.keys():
        mine, theirs, agreed = local.get(key), remote.get(key), base.get(key)
        if mine is None:
            if agreed is not None and digest(theirs) == agreed:
                result.deleted.add(key)
                continue
            chosen = theirs
        elif theirs is None:
            if key in deleted and digest(mine) == agreed:
                continue
            chosen = mine
        elif digest(mine) == digest(theirs) or digest(theirs) == agreed:
            chosen = mine
        elif digest(mine) == agreed:
            chosen = theirs
        else:
            chosen = mine
            result.conflicts += 1
            if kind(key) in COPIED:
                copy = {**theirs, "id": new_id(), "name": f"{theirs['name'][:180]} (GitHub)"}
                result.entities[f"{kind(key)}:{copy['id']}"] = copy
        result.entities[key] = chosen
        result.deleted.discard(key)
    _restore_parents(result, local, remote)
    return result


def _restore_parents(result: Merged, local: Entities, remote: Entities) -> None:
    """What was added to a container that the other side deleted keeps the container."""
    # Requests come first, so that a restored collection still asks for its project.
    for child_kind in ("request", "collection", "environment"):
        parent_kind, column = PARENTS[child_kind]
        for key, entity in list(result.entities.items()):
            if kind(key) != child_kind:
                continue
            parent = f"{parent_kind}:{entity[column]}"
            if parent in result.entities:
                continue
            found = local.get(parent) or remote.get(parent)
            if found is None:
                del result.entities[key]
                continue
            result.entities[parent] = found
            result.deleted.discard(parent)
