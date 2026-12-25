from typing import Annotated

from pydantic import Field, StringConstraints

from app.modules.workspace.schemas import InputModel, Name, OutputModel

VariableName = Annotated[
    str, StringConstraints(strip_whitespace=True, pattern=r"^[\w.-]+$", max_length=200)
]


class VariableInput(InputModel):
    id: str | None = Field(default=None, max_length=32)
    key: VariableName
    # None keeps the stored secret: clients never receive it and cannot send it back.
    value: str | None = Field(default=None, max_length=100_000)
    secret: bool = False
    enabled: bool = True


class EnvironmentCreate(InputModel):
    project_id: str
    name: Name
    variables: list[VariableInput] = Field(default_factory=list, max_length=1000)


class EnvironmentUpdate(InputModel):
    name: Name | None = None
    variables: list[VariableInput] | None = Field(default=None, max_length=1000)


class VariableRename(InputModel):
    old_key: VariableName
    new_key: VariableName


class VariableRenameOut(OutputModel):
    environments: int
    requests: int


class VariableOut(OutputModel):
    id: str
    key: str
    value: str | None
    has_value: bool
    secret: bool
    enabled: bool


class EnvironmentOut(OutputModel):
    id: str
    project_id: str
    name: str
    variables: list[VariableOut]
