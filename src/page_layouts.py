"""Button and info page layouts per device class (tablet, phone and touchscreen).

The tablet layout (`page:<id>` in layouts.json) and the phone's (`page:<id>:phone-pages`) are separate sets of widgets. A
phone shows a page as one or more screens of a fixed size, so nothing scrolls: each of its widgets names its "screen".
Until a page is edited for the phone, its screens are filled from the tablet's widgets.
(`page:<id>:phone` is how versions up to 0.2 stored a phone: only positions. Its order and sizes are still used for that.)
A touchscreen (the Corsair Xeneon Edge, app/touch_window.js) works like a phone, with screens of its own sizes: one for buttons and info
side by side, one for either alone, and both again for a screen that stands upright (TOUCH_SIZES; src/web/touch-screen.js picks one).
Pure functions: no file access, inputs are never changed.
"""
import copy

PHONE_COLS = 16  # fits three 4-cell tiles with 1-cell gaps and margins
PHONE_ROWS = 21  # and four rows of them
SIZE_PRESETS = {"S": (3, 3), "M": (4, 4), "L": (6, 6), "Wide": (8, 4)}
POSITION_KEYS = ("col", "row", "colspan", "rowspan")
# Where widgets may sit: positions start + k*step, spans n*step - gap. Buttons use every cell;
# info pages use units (see info_pages.INFO_GRID). The right margin equals the left one (start - 1).
BUTTON_GRID = {"start": 1, "step": 1, "gap": 0, "phone_cols": PHONE_COLS, "phone_rows": PHONE_ROWS}


# Per touchscreen layout: cells for a button page, units for an info page (cols, rows). Each has about the shape of its part of
# a 2560 x 720 screen without the page bar, so a cell is about 32 px there: a button is as wide as a finger needs.
TOUCH_SIZES = {
	"edge": ((41, 21), (12, 6)),
	"edge-wide": ((81, 21), (25, 6)),
	"edge-tall": ((21, 36), (7, 12)),
	"edge-long": ((21, 71), (7, 25)),
}
DEVICE_ENDINGS = (":phone", ":phone-pages", *(f":{device}" for device in TOUCH_SIZES))


def snap_span(span, grid):
	if grid["step"] == 1:
		return max(1, span)
	units = max(1, round((span + grid["gap"]) / grid["step"]))
	return units * grid["step"] - grid["gap"]


def max_span(first, last, grid):
	units = (last - first + 1 + grid["gap"]) // grid["step"]
	return max(1, units * grid["step"] - grid["gap"])


def _on_grid(value, grid):
	return value >= grid["start"] and (value - grid["start"]) % grid["step"] == 0


def phone_view(view):
	return view + ":phone"


def phone_pages_view(view):
	return view + ":phone-pages"


def device_view(view, device):
	"""Under which name a device with screens (a phone or a touchscreen) keeps its own layout of this page."""
	return phone_pages_view(view) if device == "phone" else f"{view}:{device}"


def touch_grid(device, grid=None):
	"""The grid with a touchscreen's size in place of the phone's."""
	grid = grid or BUTTON_GRID
	cells, units = TOUCH_SIZES[device]
	if grid["step"] == 1:
		cols, rows = cells
	else:
		cols, rows = (2 * (grid["start"] - 1) + count * grid["step"] - grid["gap"] for count in units)
	return {**grid, "phone_cols": cols, "phone_rows": rows}


def _overlaps(a, b):
	return (a["col"] < b["col"] + b["colspan"] and b["col"] < a["col"] + a["colspan"]
		and a["row"] < b["row"] + b["rowspan"] and b["row"] < a["row"] + a["rowspan"])


def _position(widget):
	return {key: int(widget.get(key, 1)) for key in POSITION_KEYS}


def _place(widgets, cols, placed, grid=None):
	"""Place widgets (reading order) around the already placed spots; returns id -> spot.
	A widget keeps its spot if it fits, is on the grid and is free; else it takes the next free grid spot."""
	grid = grid or BUTTON_GRID
	last = cols - (grid["start"] - 1)  # last column a widget may use
	spots = {}
	taken = list(placed)
	for widget in sorted(widgets, key=lambda item: (item.get("row", 1), item.get("col", 1))):
		spot = _position(widget)
		# only a widget wider than the device shrinks
		spot["colspan"] = min(snap_span(spot["colspan"], grid), max_span(grid["start"], last, grid))
		spot["rowspan"] = snap_span(spot["rowspan"], grid)
		spot["col"] = max(1, spot["col"])
		spot["row"] = max(1, spot["row"])
		fits = spot["col"] + spot["colspan"] - 1 <= last and _on_grid(spot["col"], grid) and _on_grid(spot["row"], grid)
		if not fits or any(_overlaps(spot, other) for other in taken):
			spot = _first_free(spot["colspan"], spot["rowspan"], last, taken, spot["row"], grid)
		spots[widget["id"]] = spot
		taken.append(spot)
	return spots


def _first_free(colspan, rowspan, last, taken, start_row, grid):
	start, step = grid["start"], grid["step"]
	row = start + max(0, -(-(start_row - start) // step)) * step  # first grid row at or below start_row
	while True:
		for col in range(start, last - colspan + 2, step):
			spot = {"col": col, "row": row, "colspan": colspan, "rowspan": rowspan}
			if not any(_overlaps(spot, other) for other in taken):
				return spot
		row += step


def _with_kind(widget):
	widget.setdefault("kind", "button")
	return widget


def tablet_layout(tablet, grid=None):
	"""The page as PC and tablet show it. With a unit grid (info pages), widgets off the grid are snapped onto it."""
	layout = copy.deepcopy(tablet)
	layout["widgets"] = [_with_kind(widget) for widget in layout.get("widgets", [])]
	if grid and grid["step"] > 1:
		margins = 2 * (grid["start"] - 1)
		units = max(1, round((int(layout.get("cols") or 36) - margins + grid["gap"]) / grid["step"]))
		layout["cols"] = margins + units * grid["step"] - grid["gap"]  # whole units plus both margins
		spots = _place(layout["widgets"], layout["cols"], [], grid)
		for widget in layout["widgets"]:
			widget.update(spots[widget["id"]])
	return layout


def phone_layout(tablet, stored, old=None, grid=None):
	"""The page as a phone shows it: "screens" of "cols" x "rows" cells, each widget with its "screen".
	stored: the phone's own layout, or None: then the tablet's widgets fill the screens. old: a phone arrangement of 0.2."""
	grid = grid or BUTTON_GRID
	size = {"view": tablet.get("view"), "cols": grid["phone_cols"], "rows": grid["phone_rows"]}
	if stored:
		widgets = [_with_kind(widget) for widget in copy.deepcopy(stored.get("widgets", []))]
		return {**size, "widgets": widgets, "screens": max([1, int(stored.get("screens") or 1)] + [widget.get("screen", 0) + 1 for widget in widgets])}
	widgets = [_with_kind(widget) for widget in copy.deepcopy(tablet.get("widgets", []))]
	spots = (old or {}).get("widgets", {})
	if all(widget["id"] in spots for widget in widgets):
		for widget in widgets:
			widget.update(_position(spots[widget["id"]]))
	widgets.sort(key=lambda item: (item.get("screen") or 0, item.get("row", 1), item.get("col", 1)))
	return {**size, "widgets": widgets, "screens": _fill_screens(widgets, grid)}


def touch_layout(tablet, stored, device, others=(), grid=None):
	"""The page as a touchscreen shows it, in the shape of phone_layout(). Until it is edited there it starts as the page of
	another of the touchscreen's layouts (others) or the tablet's: arranged the same, in the middle, if that fits on one screen."""
	grid = touch_grid(device, grid)
	if stored:
		return phone_layout(tablet, stored, None, grid)
	source = next((layout for layout in others if layout), tablet)
	kept = _keep_arrangement(source, grid)
	return phone_layout(tablet, kept, None, grid) if kept else phone_layout({**source, "view": tablet.get("view")}, None, None, grid)


def _keep_arrangement(layout, grid):
	"""The widgets moved to the middle of the screen, or None if they need more than one."""
	widgets = copy.deepcopy(layout.get("widgets", []))
	if not widgets or any(widget.get("screen") for widget in widgets) or not all(key in widget for widget in widgets for key in POSITION_KEYS):
		return None
	for col, span, size in (("col", "colspan", grid["phone_cols"]), ("row", "rowspan", grid["phone_rows"])):
		first = min(widget[col] for widget in widgets)
		used = max(widget[col] + widget[span] for widget in widgets) - first
		if used > size - 2:
			return None
		start = 2 + (size - 2 - used) // 2 // grid["step"] * grid["step"]
		for widget in widgets:
			widget[col] += start - first
	return {"widgets": [{**widget, "screen": 0} for widget in widgets], "screens": 1}


def _fill_screens(widgets, grid):
	"""Place widgets in order, each on the first screen with room, one cell apart. -> the number of screens"""
	cols, rows, step = grid["phone_cols"], grid["phone_rows"], grid["step"]
	screens = [[]]
	for widget in widgets:
		position = _position(widget)
		width, height = (min(snap_span(position[key], grid), most - 2) for key, most in (("colspan", cols), ("rowspan", rows)))
		number, spot = 0, None
		while not spot:
			if number == len(screens):
				screens.append([])
			# With its gap to the right and below, so neighbours never touch.
			spots = ({"col": col, "row": row, "colspan": width + 1, "rowspan": height + 1}
				for row in range(2, rows - height + 1, step) for col in range(2, cols - width + 1, step))
			spot = next((spot for spot in spots if not any(_overlaps(spot, other) for other in screens[number])), None)
			number += 1
		screens[number - 1].append(spot)
		widget.update(col=spot["col"], row=spot["row"], colspan=width, rowspan=height, screen=number - 1)
	return len(screens)


def save_tablet(tablet, posted):
	"""The new tablet layout from an edited one."""
	tablet = copy.deepcopy(tablet)
	tablet["widgets"] = [_with_kind(copy.deepcopy(widget)) for widget in posted.get("widgets", [])]
	for key in ("cols", "rows"):
		if posted.get(key):
			tablet[key] = int(posted[key])
	return tablet
