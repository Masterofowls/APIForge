from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.core.config import Settings
from app.core.errors import register_error_handlers
from app.core.security import TOKEN_HEADER, require_token
from app.database.session import (
    create_database_engine,
    create_session_factory,
    prepare_schema,
)
from app.modules.backup.router import router as backup_router
from app.modules.dashboard.router import router as dashboard_router
from app.modules.environments.router import router as environments_router
from app.modules.execution.router import router as execution_router
from app.modules.files.router import router as files_router
from app.modules.importing.router import router as importing_router
from app.modules.postman.router import router as postman_router
from app.modules.runs.manager import RunManager
from app.modules.runs.router import router as runs_router
from app.modules.samples.router import router as samples_router
from app.modules.workspace.router import router as workspace_router

DESKTOP_ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"]
DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]


def create_app(settings: Settings) -> FastAPI:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = create_database_engine(settings.resolved_database_url)
    session_factory = create_session_factory(engine)
    runs = RunManager(session_factory, settings.files_dir)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        prepare_schema(engine)
        runs.mark_interrupted()
        yield
        runs.shutdown()
        engine.dispose()

    app = FastAPI(
        title="APIForge",
        lifespan=lifespan,
        openapi_url="/openapi.json" if settings.dev else None,
    )
    app.state.settings = settings
    app.state.session_factory = session_factory
    app.state.runs = runs

    app.add_middleware(
        CORSMiddleware,
        allow_origins=DESKTOP_ORIGINS + (DEV_ORIGINS if settings.dev else []),
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", TOKEN_HEADER],
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    register_error_handlers(app)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    api = APIRouter(prefix="/api", dependencies=[Depends(require_token)])
    for router in (
        workspace_router,
        environments_router,
        files_router,
        execution_router,
        runs_router,
        dashboard_router,
        postman_router,
        samples_router,
        importing_router,
        backup_router,
    ):
        api.include_router(router)
    app.include_router(api)
    return app
