"""What goes into the bundle besides the Python code. Never src/web/sc-icons: those are the game's files, extracted
from each player's own install by the setup. Nor src/web/makers: the ship makers' logos, on the development PC only."""
from pathlib import Path

LEFT_OUT = {"sc-icons", "makers"}


def web_files(root):
	"""[(source file, target folder)] for PyInstaller's datas; every file keeps its place under the repo root."""
	root = Path(root)
	web = root / "src" / "web"
	files = [path for path in sorted(web.rglob("*")) if path.is_file() and not LEFT_OUT & set(path.relative_to(web).parts)]
	return [(str(path), str(path.parent.relative_to(root))) for path in [*files, root / "src" / "mock_actions.json"]]
