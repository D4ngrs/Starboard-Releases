"""Game screenshots for the Overlay tab's preview backdrop (spec 2026-12-21-overlay-setup-tab-design.md, part 4).

One picture per overlay page, taken by the HUD from the game window, plus a small copy for the preview on a tablet or
phone. A page without its own picture uses the most recent one. Never committed (screenshots/ is in .gitignore).
"""
import io
from pathlib import Path

from PIL import Image

from src import app_paths

DIR = app_paths.screenshots_dir()
SMALL_WIDTH = 1280


def _name(page, small):
	return f"overlay-{page}{'-small' if small else ''}.png"


def save(page, png):
	"""Store a page's picture and its small copy. Raises OSError/ValueError for data Pillow can't read."""
	image = Image.open(io.BytesIO(png))
	image.load()
	DIR.mkdir(parents=True, exist_ok=True)
	image.save(DIR / _name(page, False), "PNG")
	if image.width > SMALL_WIDTH:
		image = image.resize((SMALL_WIDTH, round(image.height * SMALL_WIDTH / image.width)), Image.LANCZOS)
	image.save(DIR / _name(page, True), "PNG")


def newest():
	"""The picture taken last, of whichever page, or None."""
	taken = [p for p in DIR.glob("overlay-*.png") if not p.name.endswith("-small.png")] if DIR.is_dir() else []
	return max(taken, key=lambda p: p.stat().st_mtime, default=None)


def path_for(page, small):
	"""The page's own picture, else the most recently written one of any page, else None."""
	own = DIR / _name(page, small)
	if own.is_file():
		return own
	pattern = "overlay-*-small.png" if small else "overlay-*.png"
	candidates = [p for p in DIR.glob(pattern) if small or not p.name.endswith("-small.png")] if DIR.is_dir() else []
	return max(candidates, key=lambda p: p.stat().st_mtime, default=None)
