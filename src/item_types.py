"""What an item is ("Assault Rifle", "Shield Generator"), from the game's own English texts: an item's description says
"Item Type: ...", and of many also "Size", "Grade" and "Class". Read once per game version into item-types.json beside the icons, never bundled.
"""
import json
import re
from pathlib import Path

from src import game_assets

FILE = "item-types.json"
TEXTS = "data\\localization\\english\\global.ini"
TYPE = re.compile(r"I?tem Type:\s*(.+?)\s*(?:\\n|$)")  # the "I" is missing in some
SIZE = re.compile(r"(?:^|\\n)\s*Size:\s*S?(\d+)\s*(?:\\n|$)")  # "S0" or "1"; not "16 cm"
GRADE = re.compile(r"(?:^|\\n)\s*Grade:\s*([A-D])\s*(?:\\n|$)")
CLASS = re.compile(r"(?:^|\\n)\s*Class:\s*(.+?)\s*(?:\\n|$)")
VERSION = 2
ARMOR = re.compile(r"_(light|medium|heavy|superheavy)_(arms|legs|core|helmet|backpack)_")  # some have no description


def parse(text):
	"""{name in small letters: {type, size, grade, class}} of every item that the game describes, as far as it says them."""
	texts = {}
	for line in text.splitlines():
		key, _, value = line.partition("=")
		texts[key.split(",")[0].strip().lower()] = value.strip()
	found = {}
	for key, name in texts.items():
		if "name" not in key or not name:
			continue
		about = texts.get(key.replace("name", "desc", 1), "")
		said, armor = TYPE.search(about), ARMOR.search(key)
		what = said[1] if said else f"{armor[1].replace('superheavy', 'super heavy').title()} {'Backpack' if armor[2] == 'backpack' else 'Armor'}" if armor else None
		if what:
			found.setdefault(name.lower(), []).append({"type": what, **details(about)})
	return {name: {key: same([item[key] for item in items]) for key in items[0]} for name, items in found.items() if same([item["type"] for item in items])}


def same(values):
	"""What all of them say, else None: nobody knows which one is meant."""
	return values[0] if len(set(values)) == 1 else None


def details(about):
	size, grade, group = (found[1] if (found := pattern.search(about)) else None for pattern in (SIZE, GRADE, CLASS))
	return {"size": int(size) if size else None, "grade": grade, "class": re.sub(r"^Energy\s\((.+)\)$", r"\1", group) if group else None}


def refresh(p4k, folder):
	"""The items from the file, read from the game again after its update. Names that the game changed stay known."""
	path, state = Path(folder) / FILE, None
	try:
		kept = json.loads(path.read_text(encoding="utf-8"))
		if kept["version"] != VERSION:
			raise ValueError("written by another Starboard")
	except (OSError, ValueError, KeyError, TypeError):
		kept = {"game": None, "items": {}}
	if p4k:
		about = Path(p4k).stat()
		state = [about.st_size, int(about.st_mtime)]
	if not state or state == kept["game"]:
		return kept["items"]
	with open(p4k, "rb") as handle:
		text = game_assets.read_entry(handle, *game_assets.central_directory(handle)[TEXTS]).decode("utf-8-sig", "replace")
	items = {**kept["items"], **parse(text)}
	part = path.with_suffix(".part")
	part.write_text(json.dumps({"version": VERSION, "game": state, "items": items}, ensure_ascii=False), encoding="utf-8")
	part.replace(path)
	return items


def item_of(name, items):
	"""{type, size, grade, class} of an item, each None if unknown. Blueprints call some differently: "SHLD S1 MIL-A (FR-66)"
	is the FR-66, and a name can end with its type ("Arbor MHV Mining Laser")."""
	name = name.lower()
	inner = re.search(r"\(([^()]+)\)$", name)
	found = items.get(name) or (items.get(inner[1]) if inner else None)
	what = None if found else max((what for what in {item["type"] for item in items.values()} if name.endswith(" " + what.lower())), key=len, default=None)
	return found or {"type": what, "size": None, "grade": None, "class": None}
