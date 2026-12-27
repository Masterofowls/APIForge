from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.engine.spec import Auth, RequestSpec

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
# "" is the top of the collection, "a/b" a folder inside another one.
FolderPath = Annotated[
    str,
    StringConstraints(strip_whitespace=True, pattern=r"^([^/]+(/[^/]+){0,7})?$", max_length=600),
]


Color = Literal["orange", "red", "green", "teal", "blue", "purple", "yellow", "pink", "gray"]
Icon = Literal[
    "folder",
    "cart",
    "user",
    "lock",
    "bolt",
    "database",
    "cloud",
    "star",
    "code",
    "globe",
    "key",
    "rocket",
    "heart",
    "flag",
    "mail",
    "card",
    "chart",
    "bug",
]


def _own_auth(auth: Auth) -> Auth:
    if auth.type == "inherit":
        raise ValueError("A collection has nothing to inherit from")
    return auth


class InputModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OutputModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class ProjectInput(InputModel):
    name: Name


class ProjectOut(OutputModel):
    id: str
    name: str


class CollectionCreate(InputModel):
    project_id: str
    name: Name


class CollectionUpdate(InputModel):
    name: Name | None = None
    auth: Annotated[Auth, AfterValidator(_own_auth)] | None = None
    color: Color | None = None
    icon: Icon | None = None


class FolderInput(InputModel):
    path: Annotated[FolderPath, Field(min_length=1)]


class FolderRename(InputModel):
    old_path: Annotated[FolderPath, Field(min_length=1)]
    new_path: Annotated[FolderPath, Field(min_length=1)]


class CopyInput(InputModel):
    name: Name


class CollectionOrder(InputModel):
    collection_ids: list[str]


class RequestSummary(OutputModel):
    id: str
    collection_id: str
    name: str
    method: str
    folder: str | None


class CollectionOut(OutputModel):
    id: str
    project_id: str
    name: str
    auth: Auth | None
    color: str | None
    icon: str | None
    folders: list[str] | None
    requests: list[RequestSummary]


class RequestCreate(InputModel):
    collection_id: str
    name: Name
    spec: RequestSpec
    folder: FolderPath = ""


class RequestUpdate(InputModel):
    collection_id: str | None = None
    # The place among the other requests of the collection.
    position: int | None = Field(default=None, ge=0)
    name: Name | None = None
    spec: RequestSpec | None = None
    folder: FolderPath | None = None


class RequestOut(RequestSummary):
    spec: RequestSpec


class RequestOrder(InputModel):
    request_ids: list[str]
