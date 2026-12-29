# Built with: uv run pyinstaller apiforge-backend.spec --noconfirm
from PyInstaller.utils.hooks import collect_all, collect_submodules

# grpc_tools compiles .proto files at run time and needs its bundled includes.
protoc_datas, protoc_binaries, protoc_imports = collect_all("grpc_tools")

analysis = Analysis(
    ["app/server.py"],
    pathex=["."],
    hiddenimports=collect_submodules("app") + collect_submodules("uvicorn") + protoc_imports,
    datas=[
        ("app/engine/script_runtime.js", "app/engine"),
        # The assistant answers from the user guide.
        ("../GUIDE.md", "app/modules/assistant"),
        *protoc_datas,
    ],
    binaries=protoc_binaries,
    excludes=["tkinter", "pytest"],
)
executable = EXE(
    PYZ(analysis.pure),
    analysis.scripts,
    exclude_binaries=True,
    name="apiforge-backend",
    # The desktop shell reads stdout, so the console stays and its window is hidden by the shell.
    console=True,
    upx=False,
)
COLLECT(executable, analysis.binaries, analysis.datas, name="apiforge-backend", upx=False)
