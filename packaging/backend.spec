# PyInstaller: dist/starboard-backend/ (run by scripts/build_app.ps1)
import sys
from pathlib import Path

ROOT = Path(SPECPATH).parent
sys.path.insert(0, SPECPATH)
import bundle_files

analysis = Analysis(
	[str(ROOT / "packaging" / "backend_main.py")],
	pathex=[str(ROOT), str(ROOT / "gen"), str(ROOT / "src")],
	datas=bundle_files.web_files(ROOT),
	hiddenimports=["sc.game.telemetry.v1.api_pb2", "sc.game.telemetry.v1.api_pb2_grpc", "sc.game.telemetry.v1.types_pb2"],
	excludes=["grpc_tools", "pytest", "numpy", "setuptools", "pip"],
)
exe = EXE(PYZ(analysis.pure), analysis.scripts, exclude_binaries=True, name="starboard-backend", console=False,
	upx=False, icon=str(ROOT / "app" / "icon" / "starboard-icon-large.png"))
COLLECT(exe, analysis.binaries, analysis.datas, name="starboard-backend", upx=False)
