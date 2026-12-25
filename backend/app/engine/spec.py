from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

ShortText = Annotated[str, StringConstraints(max_length=1000)]
LongText = Annotated[str, StringConstraints(max_length=100_000)]
Method = Annotated[
    str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z]{1,20}$")
]


class SpecModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class KeyValue(SpecModel):
    key: ShortText = ""
    value: LongText = ""
    enabled: bool = True


class FormField(KeyValue):
    type: Literal["text", "file"] = "text"
    file_id: str | None = Field(default=None, max_length=32)
    file_name: str | None = Field(default=None, max_length=300)


class Body(SpecModel):
    mode: Literal["none", "json", "graphql", "xml", "yaml", "text", "form", "multipart", "file"] = (
        "none"
    )
    text: str = Field(default="", max_length=10_000_000)
    # GraphQL only: the query is in `text`, its variables are JSON text.
    variables: LongText = ""
    fields: list[FormField] = Field(default_factory=list, max_length=500)
    file_id: str | None = Field(default=None, max_length=32)
    file_name: str | None = Field(default=None, max_length=300)


class Auth(SpecModel):
    # "inherit" takes the authorization of the collection.
    type: Literal["inherit", "none", "bearer", "basic", "api_key"] = "none"
    token: LongText = ""
    username: ShortText = ""
    password: LongText = ""
    key: ShortText = ""
    value: LongText = ""
    placement: Literal["header", "query"] = "header"


class Assertion(SpecModel):
    type: Literal["status", "response_time", "header", "json_path", "body_text"] = "status"
    target: ShortText = ""
    operator: Literal[
        "equals", "not_equals", "less_than", "greater_than", "contains", "exists", "not_exists"
    ] = "equals"
    expected: LongText = ""
    enabled: bool = True


class RequestOptions(SpecModel):
    timeout_ms: int = Field(default=30_000, ge=100, le=600_000)
    follow_redirects: bool = True
    verify_tls: bool = True


class RequestSpec(SpecModel):
    method: Method = "GET"
    url: str = Field(default="", max_length=20_000)
    # Values for the :name segments of the URL.
    path_params: list[KeyValue] = Field(default_factory=list, max_length=100)
    params: list[KeyValue] = Field(default_factory=list, max_length=500)
    headers: list[KeyValue] = Field(default_factory=list, max_length=500)
    body: Body = Field(default_factory=Body)
    auth: Auth = Field(default_factory=Auth)
    assertions: list[Assertion] = Field(default_factory=list, max_length=200)
    options: RequestOptions = Field(default_factory=RequestOptions)
