# Built with: uv run pyinstaller apiforge-backend.spec --noconfirm
from PyInstaller.utils.hooks import collect_submodules

analysis = Analysis(
    ["app/server.py"],
    pathex=["."],
    hiddenimports=collect_submodules("app") + collect_submodules("uvicorn"),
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
