"""config.json: read, update, and the Settings view's (secret-free) view of it."""
import json
from pathlib import Path

from src import app_paths, keybinds

CONFIG_PATH = app_paths.config_path()
TRUE_WORDS = ("1", "true", "yes", "on")

DEFAULTS = {
	"afk_warning_seconds": 30,
	"afk_show_in_hud": True,
	"afk_show_in_web": True,
	"hud_visible_when_tabbed_out": True,
	"phone_max_width": 600,
	"screen_reading_vtol": False,
	# Starboard's window on a touchscreen (app/touch_window.js): on or off, what it shows, and on which screen ("auto": the Xeneon Edge).
	"touch_window": False,
	"touch_show": "both",
	"touch_screen": "auto",
	"history": True,  # src/history.py: keep flight values and events on this PC
	"history_limit_mb": 200,
	"screen_reading": False,  # src/scanner.py; off until the user has tried it in the game
	# In-game overlay (spec 2026-12-20-overlay-rework-design.md): size, tint strength, visor slant in degrees, style.
	"overlay_scale": 1.0,
	"overlay_tint": 0.12,
	# Slant measured against the game's own panels (spec 2026-12-21-overlay-setup-tab-design.md, part 8); mirrored, so the
	# screen centre has none.
	"overlay_slant_bottom": 6.5,
	"overlay_slant_top": -6.5,
	"overlay_style": "default",
	# Snap grid, default "Game HUD": px of a 1440 px high screen at size 1 (origin y from the top, measured at the game's
	# bottom row of status panels).
	"overlay_grid": True,
	"overlay_snap": True,
	"overlay_grid_step_x": 123.0,  # the game's own panel spacing, measured (2026-12-21)
	"overlay_grid_step_y": 158.0,
	"overlay_grid_origin_x": 110.0,  # the game panel's centre, measured in a full screenshot (2026-12-21)
	"overlay_grid_origin_y": 1292.0,
	"overlay_quantum_idle": False,
	"overlay_hide_mobiglas": True,  # hud_overlay.py looks for it in the picture of the screen (src/mobiglas.py)
	"overlay_wide_text": True,  # words on the wide panels (distance, units); off keeps the values (user, 2026-12-21)  # show the Quantum panel while the drive is idle (user, 2026-12-21)
	"overlay_grid_fine": 8,  # snap steps per game panel, for fine adjustments (user, 2026-12-21)
}
OVERLAY_SETTINGS = (
	"overlay_scale", "overlay_tint", "overlay_slant_bottom", "overlay_slant_top", "overlay_style",
	"overlay_grid", "overlay_snap", "overlay_grid_step_x", "overlay_grid_step_y", "overlay_grid_origin_x", "overlay_grid_origin_y",
	"overlay_grid_fine", "overlay_quantum_idle", "overlay_wide_text", "overlay_hide_mobiglas",
)


def load_config():
	"""The config as a dict; {} when the file is missing or broken."""
	try:
		with CONFIG_PATH.open("r", encoding="utf-8") as config_file:
			config = json.load(config_file)
		return config if isinstance(config, dict) else {}
	except (OSError, json.JSONDecodeError):
		return {}


def update_config(changes):
	"""Merge changes into config.json (other keys untouched); returns the new config."""
	config = load_config()
	config.update(changes)
	with CONFIG_PATH.open("w", encoding="utf-8") as config_file:
		json.dump(config, config_file, indent="\t")
	return config


def setting(config, key):
	value = config.get(key, DEFAULTS[key])
	return type(DEFAULTS[key])(value)


def scan_areas(config):
	"""The areas the user drew for the screen reading: {"rock": [left, top, right, bottom]}, parts of the game's picture."""
	areas = config.get("scan_areas")
	return {part: area for part, area in areas.items() if isinstance(area, list) and len(area) == 4} if isinstance(areas, dict) else {}


def taught_symbols(config):
	"""Symbols the user taught the screen reading: {"vtol": {"size", "width", "pixels"}}, see hud_reader.learn()."""
	taught = config.get("taught_symbols")
	return {name: symbol for name, symbol in taught.items() if isinstance(symbol, dict) and {"size", "width", "pixels"} <= set(symbol)} if isinstance(taught, dict) else {}


def env_true(env, key):
	return str(env.get(key, "")).strip().lower() in TRUE_WORDS


def public_settings(config, env):
	"""What the Settings view shows. Never the passphrase or the app token."""
	return {
		"passphrase_set": bool(str(env.get("SC_PASSPHRASE", "")).strip() or str(config.get("passphrase", "")).strip()),
		"passphrase_from_env": bool(str(env.get("SC_PASSPHRASE", "")).strip()),
		"afk_warning_seconds": max(0, setting(config, "afk_warning_seconds")),
		"afk_show_in_hud": setting(config, "afk_show_in_hud"),
		"afk_show_in_web": setting(config, "afk_show_in_web"),
		"hud_visible_when_tabbed_out": setting(config, "hud_visible_when_tabbed_out"),
		"phone_max_width": setting(config, "phone_max_width"),
		"touch_window": setting(config, "touch_window"),
		"touch_show": setting(config, "touch_show"),
		"touch_screen": setting(config, "touch_screen"),
		"screen_reading": setting(config, "screen_reading"),
		"screen_reading_vtol": setting(config, "screen_reading_vtol"),
		"history": setting(config, "history"),
		"history_limit_mb": setting(config, "history_limit_mb"),
		"scan_areas": scan_areas(config),
		"taught_symbols": sorted(taught_symbols(config)),
		**{key: setting(config, key) for key in OVERLAY_SETTINGS},
		"keys": keybinds.clean(config.get("overlay_keys")),
		"default_keys": keybinds.DEFAULTS,
		"lan_enabled": config.get("lan_enabled") is True,
		"lan_env": env_true(env, "SC_LAN_ENABLED"),
		"lan_active": False,
	}
