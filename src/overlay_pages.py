"""In-game overlay pages: the info pages' pages (same auto-switch), each with its own overlay tiles and places.

A layout is stored under "overlay:<page id>" in layouts.json: {"view", "widgets": [{"id", "tile", "x", "y"}]}, with
x and y the panel's centre as fractions of the screen (so places survive a resolution change, and the slant
follows from them). A page never edited uses its defaults.
"""
from src.info_pages import INFO_PAGES

OVERLAY_PREFIX = "overlay:"

# Their names, groups, widths and settings: src/web/overlay-tiles.js (tests/test_overlay_pages.py keeps the two in step).
OVERLAY_TILES = ["health", "medical", "heart", "food", "water", "supplies", "oxygen", "helmet", "body_temp", "afk",
	"environment", "outside_temp", "air", "zone", "combat", "hull", "shields", "weapons", "warnings",
	"flight", "graph", "flight_display", "landing", "changes", "gforce", "boost", "quantum", "fuel", "range", "contract", "scan", "balance", "crime", "time",
	"performance", "network", "server", "vram"]

SHIP_TILES = ["hull", "shields", "fuel", "afk"]
DEFAULT_TILES = {
	"on_foot": ["health", "food", "water", "oxygen", "helmet", "afk"],
	"ground": ["health", "food", "water", "afk"],
}

# Defaults sit on the "Game HUD" grid row directly above the game's own status panels at the lower left (config_store
# grid defaults, as fractions of a 3440x1440 screen at size 1), so they don't cover the game's panels.
FIRST_X, ROW_Y, STEP_X = 110 / 3440, (1292 - 158) / 1440, 122 / 3440


def page_ids():
	return [page["id"] for page in INFO_PAGES]


def overlay_page_list():
	return [{"id": page["id"], "label": page["label"], "view": OVERLAY_PREFIX + page["id"]} for page in INFO_PAGES]


def page_of(view):
	"""The page id of an "overlay:<id>" view, or None."""
	if not view.startswith(OVERLAY_PREFIX):
		return None
	page = view[len(OVERLAY_PREFIX):]
	return page if page in page_ids() else None


def default_overlay_layout(page):
	tiles = DEFAULT_TILES.get(page, SHIP_TILES)
	return {
		"view": OVERLAY_PREFIX + page,
		"widgets": [{"id": f"{page}_{tile}", "tile": tile, "x": round(FIRST_X + i * STEP_X, 4), "y": round(ROW_Y, 4)} for i, tile in enumerate(tiles)],
	}
