import os
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="APIFORGE_")

    token: str = Field(min_length=16, repr=False)
    data_dir: Path
    port: int = Field(default=0, ge=0, le=65535)
    watch_stdin: bool = False
    dev: bool = False
    # Addresses of the desktop window, separated by commas.
    origins: str = ""
    # Public: the identifier of the OAuth app that signs in with a device code.
    github_client_id: str = "Ov23liu55jrCe3cwyLMj"
    # The development command puts it into the environment from the encrypted .env.local.
    groq_api_key: str = Field(
        default_factory=lambda: os.environ.get("GROQ_API_KEY", ""),
        repr=False,
    )
    database_url: str | None = Field(default=None, repr=False)

    @property
    def resolved_database_url(self) -> str:
        return self.database_url or f"sqlite:///{(self.data_dir / 'apiforge.db').as_posix()}"

    @property
    def files_dir(self) -> Path:
        return self.data_dir / "files"

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.origins.split(",") if origin.strip()]
