"""Copy the game's icons, visor parts and HUD font out of your own Star Citizen install (src/game_assets.py).

The files belong to the game, so they are never committed: run this once after cloning, and again after a patch if
an icon looks wrong. The Starboard app's setup does the same with a button.

	python scripts/extract_icons.py ["D:/Games/Roberts Space Industries/StarCitizen/LIVE/Data.p4k"]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from src import app_paths, game_assets  # noqa: E402


def main(argv):
	if len(argv) > 1:
		p4k = argv[1]
	else:
		installs = game_assets.find_installs()
		p4k = installs[0]["p4k"] if installs else None
	if not p4k or not Path(p4k).is_file():
		sys.exit("Data.p4k not found: pass its path, e.g. python scripts/extract_icons.py \"D:/.../StarCitizen/LIVE/Data.p4k\"")
	out = app_paths.assets_dir()
	missing = game_assets.extract(p4k, out)
	print(f"icons, visor parts and HUD font written to {out}")
	for path in missing:
		print("not found in this game version:", path)


if __name__ == "__main__":
	main(sys.argv)
