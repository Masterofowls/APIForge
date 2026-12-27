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
    # GraphQL only: which operation of the query to run, when it has several.
    operation: ShortText = ""
    # GraphQL only: the query is in `text`, its variables are JSON text.
    variables: LongText = ""
    fields: list[FormField] = Field(default_factory=list, max_length=500)
    file_id: str | None = Field(default=None, max_length=32)
    file_name: str | None = Field(default=None, max_length=300)


class Auth(SpecModel):
    # "inherit" takes the authorization of the collection.
    type: Literal["inherit", "none", "bearer", "basic", "api_key", "oauth2"] = "none"
    token: LongText = ""
    username: ShortText = ""
    password: LongText = ""
    key: ShortText = ""
    value: LongText = ""
    placement: Literal["header", "query"] = "header"
    # OAuth 2.0; `token` holds the access token.
    grant: Literal["client_credentials", "password", "authorization_code"] = "client_credentials"
    token_url: ShortText = ""
    auth_url: ShortText = ""
    client_id: ShortText = ""
    client_secret: LongText = ""
    scope: ShortText = ""
    refresh_token: LongText = ""
    redirect_port: int = Field(default=8765, ge=1024, le=65535)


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
    use_cookies: bool = True


class Capture(SpecModel):
    """Takes a value out of the response into a variable of the environment."""

    variable: ShortText = ""
    source: Literal["json_path", "header", "cookie", "status", "body"] = "json_path"
    path: ShortText = ""
    enabled: bool = True


class Scripts(SpecModel):
    pre: LongText = ""
    post: LongText = ""


class ProtoFile(SpecModel):
    file_id: str = Field(max_length=32)
    file_name: str = Field(default="", max_length=300)


class Grpc(SpecModel):
    # "package.Service/Method". Without .proto files the server is asked by reflection.
    method: ShortText = ""
    protos: list[ProtoFile] = Field(default_factory=list, max_length=50)


class RequestSpec(SpecModel):
    # A gRPC message and the first WebSocket message are in `body.text`.
    protocol: Literal["http", "websocket", "grpc"] = "http"
    grpc: Grpc = Field(default_factory=Grpc)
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
    captures: list[Capture] = Field(default_factory=list, max_length=100)
    scripts: Scripts = Field(default_factory=Scripts)
