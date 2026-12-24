"""The keys Starboard listens for while the overlay runs, chosen in Settings, "Keys" (user, 2026-12-23).

A key is {"vk": Windows key code, "ctrl", "shift", "alt", "name"}, or None when the action has none. Pure: used by the
server (saving) and by the overlay's process (hud_overlay.py: listening)."""
MODIFIERS = {"ctrl": 0x11, "shift": 0x10, "alt": 0x12}
FUNCTION_KEYS = range(0x70, 0x88)
# Enough on their own: keys nobody writes text with. Space, letters and so on need Ctrl or Alt.
ALONE = {*FUNCTION_KEYS, *range(0x60, 0x70), 0x13, 0x21, 0x22, 0x23, 0x24, 0x2D, 0x91}
WINDOWS = {("alt", 0x73): "Alt + F4", ("alt", 0x09): "Alt + Tab"}
ACTIONS = {"toggle": "Hide or show the overlay", "edit": "Edit the overlay", "camera": "Camera view"}


def key(vk, name, ctrl=False, shift=False, alt=False):
	return {"vk": vk, "ctrl": ctrl, "shift": shift, "alt": alt, "name": name}


DEFAULTS = {"toggle": key(0x78, "F9"), "edit": key(0x79, "F10"), "camera": key(0x73, "F4")}


def text(bound):
	return " + ".join([name.capitalize() for name in MODIFIERS if bound[name]] + [bound["name"]])


def _valid(bound):
	return isinstance(bound, dict) and type(bound.get("vk")) is int and 0 < bound["vk"] < 255 and bool(str(bound.get("name") or "").strip())


def clean(stored):
	"""The keys in use: what is stored, the default for anything missing or broken."""
	stored = stored if isinstance(stored, dict) else {}
	keys = {}
	for action, default in DEFAULTS.items():
		bound = stored.get(action, default)
		if bound is not None:
			bound = key(bound["vk"], str(bound["name"])[:20], *(bool(bound.get(name)) for name in MODIFIERS)) if _valid(bound) else default
		keys[action] = bound
	return keys


def problem(keys, changed=()):
	"""Why these keys can't be used, as a sentence for the user; None when they can. `changed`: the actions being set, so
	the sentence names the other one."""
	seen = {}
	for action, bound in sorted(keys.items(), key=lambda item: item[0] in changed):
		if bound is None:
			continue
		if bound["vk"] in MODIFIERS.values():
			return "Press another key together with Ctrl, Shift or Alt"
		for (name, vk), label in WINDOWS.items():
			if bound[name] and bound["vk"] == vk:
				return f"Windows uses {label} itself"
		# The camera key is whatever the game has: any key goes.
		if action != "camera" and bound["vk"] not in ALONE and not (bound["ctrl"] or bound["alt"]):
			return f"{text(bound)} is used for typing. Add Ctrl or Alt, or take a function key"
		combination = (bound["vk"], *(bound[name] for name in MODIFIERS))
		if combination in seen:
			return f"{text(bound)} is already used for: {ACTIONS[seen[combination]]}"
		seen[combination] = action
	return None


def codes(keys):
	return {bound["vk"] for bound in keys.values() if bound}


def tap_codes(keys):
	"""The camera key counts as a short press only: holding it adjusts the camera in the game."""
	return {keys["camera"]["vk"]} if keys["camera"] else set()


def action_for(keys, vk, held):
	"""The action of a key press, with every key held at that moment. A key without Ctrl, Shift or Alt works while they
	are held too (Shift is sprint in the game), unless another action has just that combination."""
	fitting = []
	for action, bound in keys.items():
		if bound and bound["vk"] == vk:
			wanted = [code for name, code in MODIFIERS.items() if bound[name]]
			if all(code in held for code in wanted):
				fitting.append((len(wanted), action))
	return max(fitting)[1] if fitting else None
