"""Info pages: one page of info tiles per player state, like the button pages.

The Info view follows the game: on foot (and EVA) the on-foot page, in a ship
the SCM or NAV page by the ship's master mode. Each page is stored as its own
layout ("info:<id>") in layouts.json; a page never edited uses its defaults.
Widgets are info tiles (kind "info", see src/web/tiles.js).
"""

from src.page_layouts import _first_free

INFO_PREFIX = "info:"
# Info tiles sit on a unit grid: a unit is 2x2 cells (48 px), units are 1 cell apart, the panel has a
# 1-cell margin. A tile n units wide spans n*3 - 1 cells. Positions are 2 + k*3. Any whole number of
# units is allowed; the small gauges are 2x2 units.
UNIT = 2
STEP = UNIT + 1
MARGIN = 1
PANEL_UNITS = 12
PANEL_COLS = 2 * MARGIN + PANEL_UNITS * STEP - 1  # 37
PHONE_UNITS = 6  # wide; and high:
PHONE_UNITS_HIGH = 8
INFO_GRID = {"start": 1 + MARGIN, "step": STEP, "gap": 1, "phone_cols": 2 * MARGIN + PHONE_UNITS * STEP - 1,
	"phone_rows": 2 * MARGIN + PHONE_UNITS_HIGH * STEP - 1}  # phone: 19 x 25


def span(units):
	return units * STEP - 1


# (width, height) in units, and label of each tile used below. src/web/tiles.js holds the same sizes in cells.
TILE_UNITS = {
	"position": (4, 2), "vitals": (6, 4), "health": (2, 2), "heart": (2, 2), "food": (2, 2), "water": (2, 2),
	"oxygen": (2, 2), "helmet": (2, 2), "intox": (2, 2), "body_temp": (2, 2), "outside_temp": (2, 2), "air": (2, 2), "radiation": (2, 2),
	"location": (4, 2), "contract": (4, 2), "crimestat": (2, 2), "uec": (2, 2), "shields": (4, 2), "fuel": (4, 2),
	"flight": (8, 2), "health_big": (4, 2), "heart_big": (4, 2),
	"quantum": (4, 2), "mode": (2, 2), "weapons": (4, 2), "countermeasures": (4, 2), "systems": (4, 3),
	"gear": (2, 2), "coupled": (2, 2), "cruise": (2, 2), "flight_assists": (6, 2),
	**{f"st_{state}": (2, 2) for state in ('gear_down', 'gear_up', 'gear_moving', 'landed', 'coupled_on', 'decoupled', 'esp', 'g_safe', 'proximity_assist', 'gravity_compensation', 'vtol')},
	"warnings": (6, 2), "performance": (4, 2), "network": (4, 2), "server": (4, 2), "vram": (2, 2),
	"activity": (6, 4), "map": (4, 3), "graph": (6, 4), "flight_display": (6, 6), "gmeter": (3, 3), "speed_dial": (3, 3), "compass": (3, 3), "shield_rings": (3, 3), "fuel_tanks": (3, 3), "condition": (3, 3),
	"altitude": (4, 2), "boost": (4, 2), "landing": (4, 2), "zone": (4, 2), "climate": (4, 2), "air_big": (4, 2), "balance": (4, 2), "scan": (4, 2), "rock": (4, 2),
	"heart_monitor": (6, 2),
	**{f"light_{light}": (2, 2) for light in ("pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr", "prox", "hit", "misl")},
}
TILE_SIZES = {tile: (span(w), span(h)) for tile, (w, h) in TILE_UNITS.items()}
TILE_LABELS = {
	"position": "Position", "vitals": "Vitals", "health": "Health", "heart": "Heart rate", "food": "Food",
	"water": "Water", "oxygen": "Oxygen", "intox": "Intoxication", "body_temp": "Body temperature",
	"outside_temp": "Outside temperature", "air": "Air", "helmet": "Helmet", "radiation": "Radiation", "location": "Location",
	"contract": "Contract", "crimestat": "CrimeStat", "uec": "aUEC", "shields": "Ship shields", "fuel": "Fuel (both)",
	"flight": "Flight", "health_big": "Health (big)", "heart_big": "Heart rate (big)",
	"quantum": "Quantum drive", "mode": "Master mode", "weapons": "Weapons", "countermeasures": "Countermeasures",
	"gear": "Landing gear", "coupled": "Coupled / Decoupled", "cruise": "Cruise control", "flight_assists": "Flight assists",
	**{f"st_{state}": label for state, label in [('gear_down', 'Gear down'), ('gear_up', 'Gear up'), ('gear_moving', 'Gear moving'), ('landed', 'Landed'), ('coupled_on', 'Coupled'), ('decoupled', 'Decoupled'), ('esp', 'ESP'), ('g_safe', 'G-safe'), ('proximity_assist', 'Proximity assist'), ('gravity_compensation', 'Gravity compensation'), ('vtol', 'VTOL')]},
	"systems": "Systems power", "warnings": "Warning panel", "performance": "Game performance", "network": "Network",
	"server": "Server", "vram": "Video memory",
	"activity": "Activity", "map": "Map", "graph": "Flight graph", "flight_display": "Flight display", "gmeter": "G meter", "speed_dial": "Speed dial", "compass": "Compass", "shield_rings": "Shield rings", "fuel_tanks": "Fuel tanks",
	"condition": "Condition", "altitude": "Altitude and climb", "boost": "Boost", "landing": "Landing", "zone": "Zone",
	"climate": "Temperatures", "air_big": "Air (big)", "balance": "Balance", "scan": "Scan signature", "rock": "Rock", "heart_monitor": "Heart monitor",
	**{f"light_{light}": f"Warning: {label}" for light, label in (("pwr", "Power"), ("wpn", "Weapons"), ("thr", "Thrusters"),
		("shld", "Shields"), ("cool", "Cooling"), ("qdrv", "Quantum drive"), ("radr", "Radar"), ("prox", "Proximity"),
		("hit", "Hit"), ("misl", "Missile"))},
}

INFO_PAGES = [
	{"id": "on_foot", "label": "On foot", "tiles": [
		"position", "vitals", "health", "heart", "food", "water", "oxygen", "intox", "body_temp", "outside_temp",
		"air", "radiation", "location", "contract", "crimestat", "uec"]},
	# Ship pages: Flight on top, Location centred under it with a small gauge on each side; every row full.
	{"id": "scm", "label": "Ship SCM", "tiles": ["shields", "flight", "fuel", "health", "location", "heart"]},
	{"id": "nav", "label": "Ship NAV", "tiles": ["fuel", "flight", "quantum", "health", "location", "heart"]},
	# Seat modes with their own page (operator mode), and ground vehicles (the game sends no speed, hull or fuel there). Mining and scanning start like the ship pages; edit freely.
	{"id": "mining", "label": "Mining", "tiles": ["shields", "flight", "fuel", "health", "location", "heart"]},
	{"id": "salvage", "label": "Salvage", "tiles": ["shields", "flight", "fuel", "health", "location", "heart", "contract", "balance", "zone"]},
	{"id": "scanning", "label": "Scanning", "tiles": ["shields", "flight", "fuel", "health", "location", "heart"]},
	{"id": "ground", "label": "Ground vehicle", "tiles": ["weapons", "location", "contract", "health", "heart", "food", "water", "countermeasures"]},
]
SEAT_MODE_PAGES = {
	"ACTOR_OPERATOR_MODE_MINING": "mining",
	"ACTOR_OPERATOR_MODE_SALVAGE": "salvage",
	"ACTOR_OPERATOR_MODE_SCANNING": "scanning",
}
GROUND_TYPES = {"ground", "gravlev", "boat"}


def default_layout(page):
	"""The page's tiles on the unit grid, in reading order, each in the first free spot (tall tiles leave
	room beside them that the next small tiles fill)."""
	widgets = [{"id": f"{page['id']}_{tile}", "kind": "info", "tile": tile, "label": TILE_LABELS[tile],
		"col": 1 + MARGIN, "row": 1 + MARGIN, "colspan": TILE_SIZES[tile][0], "rowspan": TILE_SIZES[tile][1]}
		for tile in page["tiles"]]
	taken = []
	for widget in widgets:
		spot = _first_free(widget["colspan"], widget["rowspan"], PANEL_COLS - MARGIN, taken, 1 + MARGIN, INFO_GRID)
		widget.update(spot)
		taken.append(spot)
	rows = max(widget["row"] + widget["rowspan"] - 1 for widget in widgets) + MARGIN
	return {"view": INFO_PREFIX + page["id"], "widgets": widgets, "cols": PANEL_COLS, "rows": rows}


DEFAULT_INFO_LAYOUTS = {INFO_PREFIX + page["id"]: default_layout(page) for page in INFO_PAGES}


def info_page_list():
	return [{"id": page["id"], "label": page["label"], "view": INFO_PREFIX + page["id"]} for page in INFO_PAGES]


def info_page_for(locomotion, master_mode, operator_mode=None, vehicle_type=None):
	"""Which info page fits the player now, or None to keep the current one (no actor data).
	Seated: ground vehicles (and boats) get the ground page; a mining, salvage or scanning seat mode its page;
	otherwise master_mode (the button state "scm" / "nav" / None) picks NAV or SCM (anything but NAV)."""
	if locomotion in ("ACTOR_LOCOMOTION_STATE_ON_FOOT", "ACTOR_LOCOMOTION_STATE_EVA"):
		return "on_foot"
	if locomotion == "ACTOR_LOCOMOTION_STATE_SEATED":
		if vehicle_type in GROUND_TYPES:
			return "ground"
		if operator_mode in SEAT_MODE_PAGES:
			return SEAT_MODE_PAGES[operator_mode]
		return "nav" if master_mode == "nav" else "scm"
	return None
