import argparse
import asyncio
import json
import os
import secrets
import sqlite3
import socket
import subprocess
import sys
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote

import grpc
import uvicorn
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field
from fastapi.responses import JSONResponse, FileResponse, HTMLResponse


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from src import app_paths  # noqa: E402  (needs ROOT on sys.path first)
RESOURCES = app_paths.resource_dir()
sys.path.insert(0, str(RESOURCES / "gen"))

from sc.game.telemetry.v1 import types_pb2
from src.action_names import action_label, group_label
from src.afk import AfkTimer
from src.button_pages import DEFAULT_PAGE_LAYOUTS, page_for_player, page_list
from src.info_pages import DEFAULT_INFO_LAYOUTS, INFO_GRID, info_page_for, info_page_list
from src.overlay_pages import OVERLAY_PREFIX, OVERLAY_TILES, default_overlay_layout, overlay_page_list, page_of
from src.button_states import STATE_SOURCES, action_icon, frame_states
from src.info_payload import BalanceTracker, ContractTracker, DamageTracker, DrainTracker, VitalsTracker, gauge_fraction, info_payload
from src.game_log import earlier_events, game_logs, LogEvents, PlayTime
from src.history import Recorder, Store
from src.blueprints import Blueprints
from src import item_types, star_map
from src.activity import midnight
from src.page_layouts import DEVICE_ENDINGS, TOUCH_SIZES, device_view, phone_layout, phone_view, save_tablet, tablet_layout, touch_layout
from src.demo import Trackers, demo_afk, demo_blueprints, demo_frame, demo_history as fill_demo_history, demo_log, demo_scan
from src.scanner import PAGES as SCAN_PAGES, PARTS as SCAN_PARTS, Scanner, scan_info, teach, try_out
from src.seat_modes import SeatMode
import src.config_store as config_store
import src.keybinds as keybinds
import src.screenshots as screenshots
import src.game_assets as game_assets
from src.client import (
	load_passphrase,
	list_triggerable_actions,
	mock_frames,
	telemetry_frames,
	trigger_game_action,
)


frames = None
passphrase = None
mock_mode = False
lan_enabled = os.environ.get("SC_LAN_ENABLED", "").strip().lower() in ("1", "true", "yes", "on")
app_token = ""
afk_timer = AfkTimer(time.monotonic())
scanner = Scanner()
recorder = Recorder()  # the history; run() gives it its file
blueprints = Blueprints()  # those received; run() gives it its file
whereabouts = star_map.Whereabouts()  # the player on the star map; run() gives it its file
screen_reading = {"scan": False, "vtol": False}  # the settings, read at the start and when they change
vtol_unsent = False  # the ship flies, and the telemetry has no VTOL state
vtol_ships = set()  # ships whose VTOL symbol was on once: only there a missing symbol means "off", not "has none"
clients = set()
LAYOUT_PATH = app_paths.layouts_path()
DEFAULT_LAYOUT = {
	"view": "default",
	"widgets": [
		{"id": "gear", "label": "Landing Gear", "action_name": "v_toggle_landing_system", "hold_ms": 0, "fire_on": "press", "col": 1, "row": 1, "colspan": 4, "rowspan": 2},
		{"id": "lights", "label": "Lights", "action_name": "v_lights", "hold_ms": 0, "fire_on": "press", "col": 5, "row": 1, "colspan": 4, "rowspan": 2},
	]
}
DEFAULT_HUD_LAYOUT = {
	"view": "hud",
	"widgets": [
		{"id": "shields", "label": "Shields", "x": 24, "y": 24, "w": 216, "h": 96},
		{"id": "hydrogen", "label": "Hydrogen", "x": 264, "y": 24, "w": 168, "h": 96},
		{"id": "boost", "label": "Boost", "x": 456, "y": 24, "w": 168, "h": 96},
		{"id": "weapons", "label": "Weapons", "x": 648, "y": 24, "w": 216, "h": 96},
		{"id": "afk", "label": "AFK kick", "x": 24, "y": 144, "w": 288, "h": 96},
	]
}
DEFAULT_OVERLAY_LAYOUT = {
	"view": "overlay-hud",
	"widgets": [
		{"id": "shields", "label": "Shields", "x": 24, "y": 24, "w": 216, "h": 96},
		{"id": "hydrogen", "label": "Hydrogen", "x": 264, "y": 24, "w": 168, "h": 96},
		{"id": "boost", "label": "Boost", "x": 456, "y": 24, "w": 168, "h": 96},
		{"id": "weapons", "label": "Weapons", "x": 648, "y": 24, "w": 216, "h": 96},
		{"id": "afk", "label": "AFK kick", "x": 24, "y": 144, "w": 288, "h": 96},
		{"id": "hunger", "label": "Hunger", "x": 336, "y": 144, "w": 168, "h": 96},
		{"id": "thirst", "label": "Thirst", "x": 528, "y": 144, "w": 168, "h": 96},
		{"id": "atmosphere", "label": "Atmosphere", "x": 720, "y": 144, "w": 216, "h": 96},
	]
}
latest = {
	"sequence": 0,
	"game": "disconnected",
	"game_mode": "",
	"menu_open": False,
	"actor": False,
	"vehicle": False,
	"weapons": False,
	"vehicle_name": "",
	"gear": "missing",
	"lights": False,
	"engines": False,
	"shields": False,
	"shield_level": None,
	"shield_faces": [],
	"hydrogen_fuel": None,
	"boost_reserves": None,
	"countermeasures": [],
	"weapons_ready": 0,
	"hunger": None,
	"thirst": None,
	"breathable_atmosphere": None,
	"locomotion": "",
	"crew_role": "",
	"turret": False,
	"seat_name": "",
	"frozen": False,
	"demo": False,
	"layouts": 0,  # goes up with every saved button or info page
}
hud_control = {
	"visible": True,
	"editing": False,
	"quit": False,  # set by POST {"quit": true}: the native HUD exits (it may run elevated)
	"screenshot": False,  # set by the Overlay tab's Take picture; the HUD grabs the game and clears it
	"pictures": 0,  # goes up with every picture that arrived, so the page knows when its own is there
	"keys": keybinds.DEFAULTS,  # the keys the HUD listens for, from Settings
	"camera_reset": False,  # the Overlay tab's "Reset to first person": the HUD resets its F4 tracking and clears it
}
# The Overlay tab's live status (server memory only): the HUD's last heartbeat, the overlay page's viewport (kept
# after the HUD stops so the preview keeps its shape) and a counter that goes up on every overlay layout or setting
# change, so the running overlay reloads within its 300 ms control poll.
HUD_RUNNING_SECONDS = 3.0
hud_last_seen = None
# Until when a key is being chosen in Settings (the HUD ignores its keys meanwhile). It runs out by itself, so a page that
# was closed in the middle can't leave the keys dead.
CHOOSING_KEY_SECONDS = 12.0
choosing_key_until = 0.0
overlay_viewport = None
overlay_version = 0


def bump_overlay_version():
	global overlay_version
	overlay_version += 1


class TriggerRequest(BaseModel):
	action_name: str
	hold_ms: int = 0
	leave: str | None = None  # a seat's mode (state id) that is on and should end; the action isn't sent then


class LayoutRequest(BaseModel):
	view: str = "default"
	widgets: list
	cols: int | None = None  # button page panel size in cells
	rows: int | None = None
	screens: int | None = Field(default=None, ge=1, le=20)  # a phone page's


class CopyLayoutRequest(BaseModel):
	to: list[str]


class AfkRequest(BaseModel):
	warning_seconds: int


class HudControlRequest(BaseModel):
	visible: bool | None = None
	editing: bool | None = None
	quit: bool | None = None
	screenshot: bool | None = None
	camera_reset: bool | None = None
	choosing_key: bool | None = None


class ViewportRequest(BaseModel):
	width: int = Field(ge=200, le=10000)
	height: int = Field(ge=200, le=10000)


def grpc_error(error):
	"""A message for the player: what went wrong talking to the game."""
	code = error.code()
	if code == grpc.StatusCode.UNAUTHENTICATED:
		return "The telemetry passphrase is wrong or was regenerated: enter the new one in Settings → Game connection"
	if code == grpc.StatusCode.UNAVAILABLE:
		return "Can't reach the game: Star Citizen isn't running or telemetry is off"
	if code == grpc.StatusCode.RESOURCE_EXHAUSTED:
		return "Too many requests: wait a second and try again"
	return f"The game reported an error ({code.name.lower() if code else 'unknown'}): {error.details()}"


# What a trigger result means for the player, by TriggerGameActionStatus.
TRIGGER_MESSAGES = {
	"TRIGGER_GAME_ACTION_STATUS_UNKNOWN_ACTION": "The game doesn't know this action",
	"TRIGGER_GAME_ACTION_STATUS_MAP_INACTIVE": "Not available here: wrong seat or mode for this action",
	"TRIGGER_GAME_ACTION_STATUS_RATE_LIMITED": "Too fast: wait a moment and press again",
	"TRIGGER_GAME_ACTION_STATUS_FAILED": "The game couldn't do that",
	"TRIGGER_GAME_ACTION_STATUS_HOLD_NOT_ALLOWED": "This action can't be held: set Hold to 0",
	"TRIGGER_GAME_ACTION_STATUS_FILTERED": "Blocked by the game right now (menu, cutscene, or you can't act)",
}


FILL_DAYS = 14


async def fill_history(recorder, find):
	"""Once after the start: destroyed ships and blueprints of the saved sessions that Starboard didn't note itself, from the game's older logs."""
	try:
		sessions = [(session["began"], session["ended"]) for session in recorder.store.sessions()]
		found = await asyncio.to_thread(lambda: earlier_events(find(), log_events.since - FILL_DAYS * 86400, log_events.since, log_events.names, sessions))
		added = await asyncio.to_thread(recorder.store.fill_events, found)
	except (OSError, sqlite3.Error, AttributeError) as error:  # AttributeError: closed meanwhile
		print(f"The older logs couldn't be read: {error}")
		return
	for at, kind, text in added:
		recorder.activity.add(at, kind, text=text)
	latest["activity"] = recorder.activity.news(time.time())


item_kinds = {}  # what items are, from the game's texts (src/item_types.py)
blueprint_reader = None  # the thread that reads both at the start


def read_blueprints(find):
	global item_kinds
	try:
		blueprints.catch_up(find())
	except OSError as error:
		print(f"The blueprints couldn't be read: {error}")
	try:
		item_kinds = item_types.refresh(game_file(), app_paths.assets_dir())
	except Exception as error:  # the list then has no types
		print(f"The item types couldn't be read: {type(error).__name__}: {error}")


def with_type(blueprint):
	return {**item_types.item_of(blueprint["name"], item_kinds), **blueprint}


@asynccontextmanager
async def lifespan(app):
	global blueprint_reader
	task = asyncio.create_task(stream_frames())
	if blueprints.path:
		blueprint_reader = threading.Thread(target=read_blueprints, args=(play_time.find,), daemon=True)
		blueprint_reader.start()
	if not mock_mode and recorder.store and recorder.on:
		app.state.filling = asyncio.create_task(fill_history(recorder, play_time.find))
	try:
		yield
	finally:
		stop_demo()
		scanner.stop()
		task.cancel()
		await asyncio.gather(task, return_exceptions=True)
		recorder.close()


app = FastAPI(lifespan=lifespan)


def load_app_token():
	global app_token
	app_token = os.environ.get("SC_APP_TOKEN", "").strip()
	if app_token:
		return app_token
	app_token = str(config_store.load_config().get("app_token", "")).strip()
	if not app_token:
		app_token = secrets.token_urlsafe(24)
		config_store.update_config({"app_token": app_token})
	return app_token


def local_ipv4():
	"""This PC's address in the home network, for the link on a tablet or phone."""
	found = []
	try:
		with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
			probe.connect(("8.8.8.8", 80))
			found.append(probe.getsockname()[0])
	except OSError:
		pass
	try:
		found += [entry[4][0] for entry in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)]
	except OSError:
		pass
	return home_address(found)


def home_address(addresses):
	"""The address other devices at home can reach. addresses: the internet's way out first; with a VPN that is the VPN's
	own address (10.x), which they can't."""
	def rank(address):
		if address.startswith("192.168."):
			return 3 if address.startswith("192.168.56.") else 0  # .56: VirtualBox
		if address.startswith("10."):
			return 1
		if address.startswith("172.") and 16 <= int(address.split(".")[1]) <= 31:
			return 2  # often a virtual machine's network
		return 4
	usable = [address for address in addresses if not address.startswith(("127.", "169.254."))]
	return min(usable, key=rank, default="127.0.0.1")  # the first of equals


TOKEN_COOKIE = "sc_token"


def valid_request_token(request):
	"""LAN on: the app token as ?token= or as the cookie the page load sets (module imports carry no query)."""
	if not lan_enabled:
		return True
	given = request.query_params.get("token", "") or request.cookies.get(TOKEN_COOKIE, "")
	return bool(app_token) and secrets.compare_digest(given, app_token)


def require_api_token(request):
	if lan_enabled and not valid_request_token(request):
		raise HTTPException(status_code=401, detail="Invalid app token")


WEB_DIR = RESOURCES / "src" / "web"
ASSETS_PREFIX = "sc-icons/"  # the game's own icons, parts and font: served from the data folder when packaged


def token_query(request):
	"""The ?token=... the page was opened with, for its asset URLs (empty when LAN is off)."""
	token = request.query_params.get("token", "") if request else ""
	return f"?token={quote(token)}" if token else ""


def web_file(path):
	"""A file under src/web for a URL path, or None (outside the folder, missing or a folder)."""
	base = WEB_DIR
	if path.startswith(ASSETS_PREFIX):
		base, path = app_paths.assets_dir(), path[len(ASSETS_PREFIX):]
	try:
		file = (base / path).resolve()
	except (OSError, ValueError):
		return None
	if not file.is_file() or base.resolve() not in file.parents:
		return None
	return file


def web_page(name, request):
	"""An HTML page from src/web with the token filled into its asset URLs."""
	html = (WEB_DIR / name).read_text(encoding="utf-8")
	response = HTMLResponse(html.replace("{{TOKEN_QUERY}}", token_query(request)), headers={"Cache-Control": "no-cache"})
	if lan_enabled and app_token:
		response.set_cookie(TOKEN_COOKIE, app_token, httponly=True, samesite="strict")
	return response


def afk_warning_seconds():
	return config_store.public_settings(config_store.load_config(), os.environ)["afk_warning_seconds"]


def icon_dir():
	"""Button icons: PNGs in Icons/white (the SCK3 pack, not in git). config.json "icon_dir" overrides."""
	configured = config_store.load_config().get("icon_dir")
	return (ROOT / configured) if configured else app_paths.icon_pack_dir()


def list_icons(directory):
	"""Icon names (file stems), drawn icons first, the text-only "-text" tiles after."""
	if not directory.is_dir():
		return []
	names = [path.stem for path in directory.glob("*.png") if path.is_file()]
	return sorted(names, key=lambda name: (name.lower().endswith("text"), name.lower()))


def icon_path(directory, name):
	"""The file for an icon name, or None: only names that list_icons returns, never a path."""
	if not name or "/" in name or "\\" in name or ".." in name:
		return None
	path = directory / f"{name}.png"
	return path if path.is_file() and path.parent == directory else None


def load_layout(view="default"):
	if view == "hud":
		active = active_hud_layout_name()
		if active == "Default":
			if not LAYOUT_PATH.exists():
				return DEFAULT_HUD_LAYOUT.copy()
			try:
				with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
					layouts = json.load(layout_file)
				return layouts.get("hud", DEFAULT_HUD_LAYOUT)
			except (OSError, json.JSONDecodeError):
				return DEFAULT_HUD_LAYOUT
		if not LAYOUT_PATH.exists():
			return DEFAULT_HUD_LAYOUT.copy()
		try:
			with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
				layouts = json.load(layout_file)
			return layouts.get(HUD_LAYOUT_PREFIX + active, DEFAULT_HUD_LAYOUT)
		except (OSError, json.JSONDecodeError):
			return DEFAULT_HUD_LAYOUT
	if not LAYOUT_PATH.exists():
		return default_layout_for(view)
	try:
		with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
			layouts = json.load(layout_file)
		if view == "hud":
			return layouts.get(view, DEFAULT_HUD_LAYOUT)
		return layouts.get(view, default_layout_for(view))
	except (json.JSONDecodeError, OSError):
		return default_layout_for(view)


def default_layout_for(view):
	if page_of(view):
		return default_overlay_layout(page_of(view))
	for defaults in (DEFAULT_PAGE_LAYOUTS, DEFAULT_INFO_LAYOUTS):
		if view in defaults:
			return json.loads(json.dumps(defaults[view]))
	return DEFAULT_LAYOUT


def has_default_page(view):
	return view in DEFAULT_PAGE_LAYOUTS or view in DEFAULT_INFO_LAYOUTS


def save_layout(layout):
	layouts = {}
	if LAYOUT_PATH.exists():
		try:
			with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
				layouts = json.load(layout_file)
		except (json.JSONDecodeError, OSError):
			layouts = {}
	layouts[layout["view"]] = layout
	with LAYOUT_PATH.open("w", encoding="utf-8") as layout_file:
		json.dump(layouts, layout_file, indent="\t")
	if layout["view"].startswith(OVERLAY_PREFIX):
		bump_overlay_version()
	return layout


HUD_LAYOUT_PREFIX = "hud-layout:"


def active_hud_layout_name():
	return str(config_store.load_config().get("active_hud_layout", "Default")).strip() or "Default"


drain_trackers = {}  # "food" / "water" -> DrainTracker, across frames
contract_tracker = ContractTracker()  # the game sends contract details once per revision
balance_tracker = BalanceTracker()  # the aUEC change of this play session; main() gives it its file
seat_mode = SeatMode()  # the mode of the seat, and the one to go back to
play_time = PlayTime(lambda: game_logs(config_store.load_config().get("game_p4k")))  # time played, from the game's log (read only)
log_events = LogEvents(play_time.find, time.time())  # ship kills and ended contracts, from the same log
damage_tracker = DamageTracker()  # real hits, from shield and hull drops
vitals_tracker = VitalsTracker()  # your own hits, bleeding, healing, downed, dead


GAME_STATE_LOG = app_paths.logs_dir() / "game_states.jsonl"
last_game_state = None


def log_game_state(payload):
	"""Append each change of game state, menu flag, game mode, zone, vehicle and seat (what the game sends is checked in game)."""
	global last_game_state
	you = payload["info"]["you"]
	state = (payload["game"], payload["menu_open"], payload["game_mode"], you["armistice"], you["jurisdiction"],
		payload["vehicle"], payload["vehicle_name"], payload["info"]["ship"]["type"], payload["info_page"],
		payload["seat_name"], payload["crew_role"], payload["turret"])
	if state == last_game_state:
		return
	last_game_state = state
	try:
		with GAME_STATE_LOG.open("a", encoding="utf-8") as log_file:
			log_file.write(json.dumps({"t": time.strftime("%H:%M:%S"), "game": state[0], "menu_open": state[1], "game_mode": state[2],
				"armistice": state[3], "jurisdiction": state[4], "location": you["location"],
				"vehicle": state[5], "vehicle_name": state[6], "vehicle_type": state[7], "page": state[8],
				"seat": state[9], "crew_role": state[10], "turret": state[11]}) + "\n")
	except OSError:
		pass


def in_turret(frame):
	actor = frame.actor.state
	return frame.HasField("turret") or actor.crew_role == types_pb2.ACTOR_CREW_ROLE_GUNNER or actor.operator_mode == types_pb2.ACTOR_OPERATOR_MODE_TURRET


fired_from = set()


def note_firing(frame):
	"""Weapons of a ship or a turret, not those carried on foot."""
	turret = in_turret(frame)
	if frame.HasField("force_feedback") and frame.force_feedback.gunfire > 0.01 and (turret or frame.HasField("weapons")):
		recorder.firing(time.time())
		seat = "turret" if turret else "ship"
		if seat not in fired_from:
			fired_from.add(seat)
			print(f"Recoil comes from the {seat}'s weapons", flush=True)  # not known before for turrets


def at_the_stick(frame):
	"""Whether the player may see the flight HUD: turrets have another one, without the VTOL symbol. The seat's name or role
	doesn't say who flies (some co-pilots do, as "crew"): the game sends flight data only to who controls the ship."""
	return not in_turret(frame) and frame.HasField("vehicle") and frame.vehicle.state.HasField("flight")


def read_vtol(ship, flight, states, flying=True):
	"""Fill in the VTOL state from the HUD's symbol where the telemetry doesn't send it."""
	global vtol_unsent
	vtol_unsent = flying and bool(flight) and flight["vtol"] is None
	seen = scanner.vtol_state() if vtol_unsent and scanner.ship == ship else None
	if seen == "on" and ship not in vtol_ships:
		vtol_ships.add(ship)
		config_store.update_config({"vtol_ships": sorted(vtol_ships)})
	if seen and ship in vtol_ships:
		flight["vtol"] = states["vtol"] = "deployed" if seen == "on" else "retracted"


def scan_jobs():
	"""What the screen is read for right now."""
	if mock_mode or latest["game"] != "GAME_STATE_IN_GAME":
		return set()
	jobs = {"scan"} if screen_reading["scan"] and latest["info_page"] in SCAN_PAGES else set()
	return jobs | {"vtol"} if screen_reading["vtol"] and vtol_unsent else jobs


def frame_payload(frame, demo=None):
	"""One frame as the views get it. demo: the demo's own Trackers, in place of the player's."""
	game_state = "GAME_STATE_UNSPECIFIED"
	game_mode = ""
	menu_open = False
	if frame.HasField("game"):
		game_state = types_pb2.GameState.Name(frame.game.state)
		game_mode = frame.game.game_mode
		menu_open = frame.game.menu_open

	vehicle_name = ""
	gear = "missing"
	lights = False
	engines = False
	shields = False
	shield_level = None
	shield_faces = []
	hydrogen_fuel = None
	boost_reserves = None
	countermeasures = []
	weapons_ready = 0
	hunger = None
	thirst = None
	breathable_atmosphere = None
	locomotion = ""
	crew_role = ""
	if frame.HasField("actor"):
		locomotion = types_pb2.ActorLocomotionState.Name(frame.actor.state.locomotion)
		crew_role = types_pb2.ActorCrewRole.Name(frame.actor.state.crew_role)
		vitals = frame.actor.vitals
		hunger = gauge_fraction(vitals.hunger)
		thirst = gauge_fraction(vitals.thirst)
		# proto3 omits false: with an actor present, a missing flag means not breathable.
		breathable_atmosphere = frame.actor.environment.breathable_atmosphere
	if frame.HasField("vehicle"):
		vehicle_name = frame.vehicle.state.name
		lights = frame.vehicle.state.lights_enabled
		if frame.vehicle.state.HasField("flight"):
			flight_state = frame.vehicle.state.flight.state
			if flight_state.HasField("gear"):
				gear = types_pb2.VehicleComponentDeploymentState.Name(
					flight_state.gear
				)
			flight = frame.vehicle.state.flight
			if flight.HasField("instruments"):
				hydrogen_fuel = flight.instruments.hydrogen_fuel
				boost_reserves = flight.instruments.boost.reserves
		if frame.vehicle.state.HasField("power"):
			engines = frame.vehicle.state.power.engines
			shields = frame.vehicle.state.power.shield_generators
		if frame.vehicle.state.HasField("shields"):
			shield_level = frame.vehicle.state.shields.level
			shield_faces = list(frame.vehicle.state.shields.faces)
	if frame.HasField("weapons"):
		for weapon in frame.weapons.weapons:
			if weapon.ready_to_fire:
				weapons_ready += 1
		for countermeasure in frame.weapons.countermeasures:
			countermeasures.append({
				"type": types_pb2.Countermeasures.CountermeasureType.Name(countermeasure.type),
				"amount": countermeasure.amount,
			})

	states = frame_states(frame)
	info = info_payload(frame)
	info["contract"] = (demo.contract if demo else contract_tracker).update(frame)
	info["ship"]["damage"] = (demo.damage if demo else damage_tracker).update(info["ship"])
	events = [types_pb2.GameEvent.GameEventType.Name(e.type) for e in frame.events.events] if frame.HasField("events") else []
	info["you"]["state"] = (demo.vitals if demo else vitals_tracker).update(info["you"]["health"], events)
	drains = demo.drains if demo else drain_trackers
	now_s = frame.header.game_time_unix_ms / 1000 if frame.header.game_time_unix_ms else time.monotonic()
	you = info["you"]
	you["food_minutes"] = drains.setdefault("food", DrainTracker()).update(you["hunger"], now_s)
	you["water_minutes"] = drains.setdefault("water", DrainTracker()).update(you["thirst"], now_s)
	ship = info["ship"]
	ship["hydrogen_minutes"] = drains.setdefault(f"hydrogen {ship['name']}", DrainTracker()).update(ship["hydrogen_fuel"], now_s) if ship["name"] else None
	player = frame.actor.state.player_name if frame.HasField("actor") else ""
	balance = demo.balance if demo else balance_tracker
	from_log = not demo and not mock_mode
	played = play_time.minutes(time.time()) if from_log else None
	if from_log and not play_time.looked:
		you["uec_session"] = None  # known within a second
	else:
		you["uec_session"] = balance.update(you["uec"], player, time.time(), play_time.found if from_log else None)
	you["session_minutes"] = played if played is not None else balance.minutes(time.time())  # without a log: since Starboard saw you
	if demo:
		signature, info["rock"] = demo_scan(time.monotonic() - demo_started)
		info["scan"] = scan_info(signature) if signature else None
	else:
		info["scan"], info["rock"] = scanner.info(), scanner.rock_info()
		read_vtol(vehicle_name, info["flight"], states, at_the_stick(frame))
	operator_mode = types_pb2.ActorOperatorMode.Name(frame.actor.state.operator_mode) \
		if frame.HasField("actor") and frame.actor.state.HasField("operator_mode") else None
	if not demo:
		seat_mode.saw(operator_mode)
	return {
		"sequence": frame.header.sequence,
		"game": game_state,
		"game_mode": game_mode,
		"menu_open": menu_open,
		"actor": frame.HasField("actor"),
		"vehicle": frame.HasField("vehicle"),
		"weapons": frame.HasField("weapons"),
		"vehicle_name": vehicle_name,
		"gear": gear,
		"lights": lights,
		"engines": engines,
		"shields": shields,
		"shield_level": shield_level,
		"shield_faces": shield_faces,
		"hydrogen_fuel": hydrogen_fuel,
		"boost_reserves": boost_reserves,
		"countermeasures": countermeasures,
		"weapons_ready": weapons_ready,
		"hunger": hunger,
		"thirst": thirst,
		"breathable_atmosphere": breathable_atmosphere,
		"locomotion": locomotion,
		"crew_role": crew_role,
		"turret": in_turret(frame),
		"seat_name": frame.actor.state.seat_name,
		"states": states,
		"page": page_for_player(locomotion, crew_role, operator_mode),
		"info_page": info_page_for(locomotion, states.get("master_mode"), operator_mode, info["ship"]["type"]),
		"frozen": latest["frozen"],
		"info": info,
	}


@app.get("/api/layouts")
async def get_layouts(request: Request):
	require_api_token(request)
	if not LAYOUT_PATH.exists():
		return {"layouts": {"default": DEFAULT_LAYOUT}}
	try:
		with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
			layouts = json.load(layout_file)
	except (json.JSONDecodeError, OSError):
		layouts = {}
	layouts.setdefault("default", DEFAULT_LAYOUT)
	return {"layouts": layouts}


@app.get("/api/button-pages")
async def get_button_pages(request: Request):
	require_api_token(request)
	return {"pages": page_list()}


@app.get("/api/info-pages")
async def get_info_pages(request: Request):
	require_api_token(request)
	return {"pages": info_page_list()}


@app.get("/api/overlay-pages")
async def get_overlay_pages(request: Request):
	require_api_token(request)
	return {"pages": overlay_page_list(), "tiles": OVERLAY_TILES}


def require_overlay_page(view):
	"""404 for an "overlay:" view that names no page."""
	if view.startswith(OVERLAY_PREFIX) and not page_of(view):
		raise HTTPException(status_code=404, detail="Unknown page")


@app.get("/api/button-pages/{view}/default")
async def get_button_page_default(request: Request, view: str):
	require_api_token(request)
	if view not in DEFAULT_PAGE_LAYOUTS:
		raise HTTPException(status_code=404, detail="Unknown page")
	return default_layout_for(view)


def is_page_view(view):
	return has_default_page(view) or (view.startswith(("page:", "info:")) and not view.endswith(DEVICE_ENDINGS))


def stored_layout(key):
	"""What layouts.json holds under this key, or None."""
	try:
		with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
			return json.load(layout_file).get(key)
	except (OSError, json.JSONDecodeError):
		return None


def delete_layout_key(key):
	if not LAYOUT_PATH.exists():
		return
	try:
		with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
			layouts = json.load(layout_file)
	except (OSError, json.JSONDecodeError):
		return
	if layouts.pop(key, None) is not None:
		with LAYOUT_PATH.open("w", encoding="utf-8") as layout_file:
			json.dump(layouts, layout_file, indent="\t")


def has_screens(device):
	"""A phone or a touchscreen: its pages are sets of their own, on screens of a fixed size."""
	return device == "phone" or device in TOUCH_SIZES


async def layouts_changed():
	"""Tell the pages that a layout was saved: the touchscreen's window then loads its own again."""
	latest["layouts"] = latest.get("layouts", 0) + 1
	await broadcast(latest)


def grid_for(view):
	"""Info pages use the unit grid; button pages every cell."""
	return INFO_GRID if view.startswith("info:") else None


def page_for_device(view, device):
	"""A button or info page as the device shows it. Phones and touchscreens have a set of their own."""
	if device == "phone":
		return phone_layout(load_layout(view), stored_layout(device_view(view, "phone")), stored_layout(phone_view(view)), grid_for(view))
	if device in TOUCH_SIZES:
		others = [stored_layout(device_view(view, other)) for other in TOUCH_SIZES if other != device]
		return touch_layout(tablet_layout(load_layout(view), grid_for(view)), stored_layout(device_view(view, device)), device, others, grid_for(view))
	return tablet_layout(load_layout(view), grid_for(view))


@app.get("/api/layouts/{view}")
async def get_layout(request: Request, view: str, device: str = "tablet"):
	require_api_token(request)
	require_overlay_page(view)
	if not is_page_view(view):
		return load_layout(view)
	return page_for_device(view, device)


@app.post("/api/layouts/{view}")
async def post_layout(request: Request, view: str, layout: LayoutRequest, device: str = "tablet"):
	require_api_token(request)
	require_overlay_page(view)
	layout.view = view
	if not is_page_view(view):
		return save_layout(layout.model_dump())
	posted = layout.model_dump()
	if has_screens(device):
		save_layout({"view": device_view(view, device), "widgets": posted["widgets"], "screens": posted["screens"] or 1})
	else:
		save_layout({**save_tablet(load_layout(view), posted), "view": view})
	await layouts_changed()
	return page_for_device(view, device)


def copyable(view):
	"""The family a view can be copied within ("info:" or "overlay:"), or None."""
	if view.startswith("info:") and is_page_view(view):
		return "info:"
	if page_of(view):
		return OVERLAY_PREFIX
	return None


def copy_layout(source, targets, device="tablet"):
	"""Copy an info or overlay page's layout onto other pages of the same kind; of an info page the one of the
	device that is edited. Not button pages: they hold different buttons per seat. Returns the views written."""
	family = copyable(source)
	if not family:
		raise HTTPException(status_code=404, detail="Unknown page")
	own = family == "info:" and has_screens(device)
	layout = page_for_device(source, device) if own else load_layout(source)
	written = []
	for target in dict.fromkeys(targets):
		if target == source or copyable(target) != family:
			continue
		save_layout({**json.loads(json.dumps(layout)), "view": device_view(target, device) if own else target})
		written.append(target)
	return written


@app.post("/api/layouts/{view}/copy")
async def post_copy_layout(request: Request, view: str, body: CopyLayoutRequest, device: str = "tablet"):
	require_api_token(request)
	copied = copy_layout(view, body.to, device)
	await layouts_changed()
	return {"copied": copied}


@app.post("/api/layouts/{view}/reset")
async def reset_layout(request: Request, view: str, device: str = "tablet"):
	require_api_token(request)
	if page_of(view):
		return save_layout(default_overlay_layout(page_of(view)))
	if not has_default_page(view):
		raise HTTPException(status_code=404, detail="Unknown page")
	if has_screens(device):
		delete_layout_key(device_view(view, device))  # filled from the tablet's page again
	else:
		save_layout(default_layout_for(view))
	await layouts_changed()
	return page_for_device(view, device)


@app.get("/api/afk")
async def get_afk(request: Request):
	require_api_token(request)
	settings = config_store.public_settings(config_store.load_config(), os.environ)
	status = demo_afk(time.monotonic() - demo_started) if latest["demo"] else afk_timer.status(time.monotonic(), settings["afk_warning_seconds"])
	status["show_in_hud"] = settings["afk_show_in_hud"]
	status["show_in_web"] = settings["afk_show_in_web"]
	return status


@app.post("/api/afk/activity")
async def post_afk_activity(request: Request):
	"""In-game input seen by the (elevated) native HUD: restart the AFK countdown.
	Input while tabbed out is never reported, so it does not stop the timer."""
	require_api_token(request)
	afk_timer.activity(time.monotonic())
	return {"ok": True}


@app.post("/api/afk")
async def post_afk(request: Request, afk: AfkRequest):
	require_api_token(request)
	warning = max(0, afk.warning_seconds)
	config_store.update_config({"afk_warning_seconds": warning})
	return {"warning_seconds": warning}


class KeyRequest(BaseModel):
	model_config = ConfigDict(extra="forbid")
	vk: int = Field(ge=1, le=254)
	ctrl: bool = False
	shift: bool = False
	alt: bool = False
	name: str = Field(min_length=1, max_length=20)


class SettingsRequest(BaseModel):
	model_config = ConfigDict(extra="forbid")
	passphrase: str | None = None
	afk_warning_seconds: int | None = Field(default=None, ge=0, le=900)
	afk_show_in_hud: bool | None = None
	afk_show_in_web: bool | None = None
	hud_visible_when_tabbed_out: bool | None = None
	lan_enabled: bool | None = None
	phone_max_width: int | None = Field(default=None, ge=360, le=1200)
	overlay_scale: float | None = Field(default=None, ge=0.6, le=2.0)
	overlay_tint: float | None = Field(default=None, ge=0.0, le=0.5)
	overlay_slant_bottom: float | None = Field(default=None, ge=-15.0, le=15.0)
	overlay_slant_top: float | None = Field(default=None, ge=-15.0, le=15.0)
	overlay_style: Literal["default", "aegis", "anvil", "argo", "drake"] | None = None
	overlay_grid: bool | None = None
	overlay_snap: bool | None = None
	overlay_grid_step_x: float | None = Field(default=None, ge=40, le=400)
	overlay_grid_step_y: float | None = Field(default=None, ge=40, le=400)
	overlay_grid_origin_x: float | None = Field(default=None, ge=0, le=1000)
	overlay_grid_origin_y: float | None = Field(default=None, ge=0, le=1440)
	overlay_grid_fine: int | None = Field(default=None, ge=4, le=16, multiple_of=2)
	overlay_quantum_idle: bool | None = None
	overlay_hide_mobiglas: bool | None = None
	overlay_wide_text: bool | None = None
	screen_reading: bool | None = None
	screen_reading_vtol: bool | None = None
	touch_window: bool | None = None
	touch_show: Literal["both", "buttons", "info"] | None = None
	touch_screen: str | None = Field(default=None, max_length=40, pattern=r"^(auto|-?\d+)$")
	history: bool | None = None
	history_limit_mb: int | None = Field(default=None, ge=50, le=5000)
	keys: dict[Literal["toggle", "edit", "camera"], KeyRequest | None] | None = None


def read_screen_setting():
	config = config_store.load_config()
	settings = config_store.public_settings(config, os.environ)
	screen_reading.update(scan=settings["screen_reading"], vtol=settings["screen_reading_vtol"])
	scanner.areas, scanner.taught = settings["scan_areas"], config_store.taught_symbols(config)
	vtol_ships.update(config.get("vtol_ships") or ())
	hud_control["keys"] = settings["keys"]


def read_history_setting():
	settings = config_store.public_settings(config_store.load_config(), os.environ)
	recorder.switch(settings["history"])
	recorder.limit(settings["history_limit_mb"])


def settings_view():
	settings = config_store.public_settings(config_store.load_config(), os.environ)
	settings["lan_active"] = lan_enabled
	if lan_enabled:
		settings["lan_url"] = f"http://{local_ipv4()}:8000/?token={app_token}"
	return settings


@app.get("/api/settings")
async def get_settings(request: Request):
	require_api_token(request)
	return settings_view()


@app.post("/api/settings")
async def post_settings(request: Request, changes: SettingsRequest):
	require_api_token(request)
	values = changes.model_dump(exclude_none=True, exclude={"keys"})
	if changes.keys:
		chosen = {action: bound.model_dump() if bound else None for action, bound in changes.keys.items()}  # None: no key
		keys = {**config_store.public_settings(config_store.load_config(), os.environ)["keys"], **chosen}
		problem = keybinds.problem(keys, chosen)
		if problem:
			raise HTTPException(status_code=400, detail=problem)
		values["overlay_keys"] = keys
	if any(key in values for key in (*config_store.OVERLAY_SETTINGS, "afk_show_in_hud")):
		bump_overlay_version()
	if "passphrase" in values:
		values["passphrase"] = values["passphrase"].strip()
	config_store.update_config(values)
	read_screen_setting()
	read_history_setting()
	return settings_view()


@app.get("/api/history")
async def get_history(request: Request):
	"""How much is saved, for Settings."""
	require_api_token(request)
	return await asyncio.to_thread(recorder.status)


def history_store():
	"""What the History page shows: the player's sessions, or the demo's."""
	global demo_store
	if not latest["demo"]:
		return recorder.store
	if not demo_store:
		demo_store = Store(":memory:")
		fill_demo_history(demo_store, time.time())
	return demo_store


@app.get("/api/history/page")
async def get_history_page(request: Request, since: float = 0):
	"""The sessions since then and what happened in them. demo: they are made up."""
	require_api_token(request)
	store = history_store()
	shown = await asyncio.to_thread(store.page, since) if store else {"sessions": [], "events": []}
	return {**shown, "demo": bool(latest["demo"]), "status": await asyncio.to_thread(recorder.status)}


@app.get("/api/blueprints")
async def get_blueprints(request: Request):
	"""For the History page's list. It stays when the history is deleted."""
	require_api_token(request)
	demo = bool(latest["demo"])
	def listed():
		return [with_type(one) for one in (demo_blueprints(history_store()) if demo else blueprints.everything())]
	return {"blueprints": await asyncio.to_thread(listed), "reading": bool(not demo and blueprint_reader and blueprint_reader.is_alive()), "demo": demo,
		"wipes": [] if demo else blueprints.told_wipes()}


class WipeRequest(BaseModel):
	at: float = Field(gt=0, lt=1e11, allow_inf_nan=False)


async def change_wipes(request, change, *args):
	require_api_token(request)
	if latest["demo"]:
		raise HTTPException(status_code=409, detail="The demo's blueprints are made up: there is nothing to change")
	try:
		return await asyncio.to_thread(change, *args)
	except OSError as error:
		print(f"The wipe couldn't be saved: {error}")
		raise HTTPException(status_code=500, detail="This couldn't be saved")


@app.post("/api/blueprints/wipes")
async def add_blueprint_wipe(request: Request, body: WipeRequest):
	"""The player says that the game took the blueprints received before `at`."""
	await change_wipes(request, blueprints.wipe, body.at)
	return {"ok": True}


@app.delete("/api/blueprints/wipes/{key}")
async def undo_blueprint_wipe(request: Request, key: int):
	if not await change_wipes(request, blueprints.undo_wipe, key):
		raise HTTPException(status_code=404, detail="This was already undone")
	return {"ok": True}


@app.get("/api/history/session/{key}")
async def get_history_session(request: Request, key: int):
	"""One session's flight values, for its graph."""
	require_api_token(request)
	store = history_store()
	flight = await asyncio.to_thread(store.flight, key) if store else None
	if not flight:
		raise HTTPException(status_code=404, detail="This session isn't saved any more")
	return flight


@app.delete("/api/history/session/{key}")
async def delete_history_session(request: Request, key: int):
	require_api_token(request)
	if latest["demo"]:
		raise HTTPException(status_code=409, detail="The demo's sessions are made up: there is nothing to delete")
	times = await asyncio.to_thread(recorder.delete, key)
	if not times:
		raise HTTPException(status_code=404, detail="This session isn't saved any more")
	if times[1] > time.time() - 60:
		log_events.since = time.time()  # it is still going on: what the log tells late belongs to it
	return {"ok": True}


@app.get("/api/graph")
async def get_graph(request: Request):
	"""The last half hour for the graphs; every message on the socket then brings the newest (latest["graph"])."""
	require_api_token(request)
	return (demo_recorder if latest["demo"] else recorder).recent.everything()


@app.get("/api/graph/fps")
async def get_fps(request: Request):
	"""The same for the frames per second (latest["fps"])."""
	require_api_token(request)
	return (demo_recorder if latest["demo"] else recorder).fps.everything()


@app.get("/api/activity")
async def get_activity(request: Request):
	"""Kills, contracts, jumps and money, for the Activity tile; latest["activity"] changes when there is something new."""
	require_api_token(request)
	return (demo_recorder if latest["demo"] else recorder).activity.everything(time.time())


def follow_place(where):
	info = latest["info"]
	where.update(info["you"]["places"], info["quantum"], time.time(), latest["game"] == "GAME_STATE_IN_GAME" and not latest["frozen"])
	latest["map"] = where.news()


star_map_job = {"running": False, "error": None}


def read_star_map(p4k):
	"""Read the places' positions from the game's files: at setup, and once at a start when they aren't there yet."""
	star_map_job.update(running=True, error=None)
	try:
		star_map.save(p4k, app_paths.assets_dir())
	except Exception as error:  # the Map page says it; everything else works without
		star_map_job["error"] = f"{type(error).__name__}: {error}"
		print(f"No star map: {star_map_job['error']}")
	finally:
		star_map_job["running"] = False


def add_new_icons(p4k):
	"""The icons this version needs and an older one didn't copy from the game yet."""
	try:
		if game_assets.add_icons(p4k, app_paths.assets_dir()):
			bump_overlay_version()  # open pages load again and show them
	except Exception as error:  # the buttons show their names instead
		print(f"No new icons: {type(error).__name__}: {error}")


def game_file():
	"""The game's Data.p4k, or None."""
	p4k = config_store.load_config().get("game_p4k")
	if not p4k or not Path(p4k).is_file():  # not stored when the icons came from an old folder
		p4k = next((found["p4k"] for found in game_assets.find_installs()), None)
	return p4k


def star_map_at_start():
	try:
		game_assets.fit_mobiglas(app_paths.assets_dir())
	except OSError as error:
		print(f"mobiGlas icon left as it is: {error}")
	map_there, new_icons = bool(star_map.load(app_paths.assets_dir())), game_assets.icons_to_add(app_paths.assets_dir())
	if map_there and not new_icons:
		return
	p4k = game_file()
	if p4k and new_icons:
		threading.Thread(target=add_new_icons, args=(p4k,), daemon=True).start()
	if p4k and not map_there:
		star_map_job["running"] = True
		threading.Thread(target=read_star_map, args=(p4k,), daemon=True).start()


@app.get("/api/map")
async def get_map(request: Request):
	"""The star map's places, or why there are none yet. Where the player is comes with every message (latest["map"])."""
	require_api_token(request)
	places = await asyncio.to_thread(star_map.load, app_paths.assets_dir())
	return {"places": places or [], "reading": star_map_job["running"], "error": star_map_job["error"]}


@app.get("/api/map/route")
async def get_map_route(request: Request):
	"""The places visited today, in order."""
	require_api_token(request)
	return {"route": star_map.route((demo_whereabouts if latest["demo"] else whereabouts).stops, midnight(time.time()))}


@app.delete("/api/history")
async def delete_history(request: Request):
	require_api_token(request)
	log_events.since = time.time()
	await asyncio.to_thread(recorder.clear)
	return await asyncio.to_thread(recorder.status)


# First-run setup (spec 2026-12-21-desktop-app-design.md, "First-run setup"): the game install, the extraction of the
# game's icons, visor parts and HUD font from it (never bundled), and the passphrase state. The app window's own
# steps (admin task, start with Windows, import) live in the Electron shell.
setup_job = {"running": False, "progress": None, "error": None, "missing": []}
setup_lock = threading.Lock()


class SetupGameRequest(BaseModel):
	model_config = ConfigDict(extra="forbid")
	p4k: str = Field(min_length=1, max_length=1000)


def setup_status():
	config = config_store.load_config()
	if setup_job["running"]:
		assets = "extracting"
	elif (app_paths.assets_dir() / "hud-font.json").is_file():
		assets = "ok"
	else:
		assets = "missing"
	return {
		"game_p4k": config.get("game_p4k") or None,
		"installs": game_assets.find_installs(),
		"assets": assets,
		"progress": setup_job["progress"],
		"passphrase_set": config_store.public_settings(config, os.environ)["passphrase_set"],
		"error": setup_job["error"],
		"missing": setup_job["missing"],
	}


def run_extraction(p4k):
	def progress(done, total):
		setup_job["progress"] = [done, total]
	try:
		setup_job["missing"] = game_assets.extract(p4k, app_paths.assets_dir(), progress)
		read_star_map(p4k)
	except Exception as error:  # shown in the setup row; the next try starts clean
		setup_job["error"] = f"{type(error).__name__}: {error}"
	finally:
		setup_job["running"] = False
		bump_overlay_version()  # open pages reload their data and pick the new files up


@app.get("/api/setup/status")
async def get_setup_status(request: Request):
	require_api_token(request)
	return setup_status()


@app.get("/api/setup/connection")
async def get_setup_connection(request: Request):
	"""Asks the game now: "ok", "wrong" (passphrase), "off" (no answer) or "none" (no passphrase yet).
	`debug`: whether the game sends its performance values; None while no frame says so."""
	require_api_token(request)
	if mock_mode:
		return {"state": "ok"}
	if not passphrase:
		return {"state": "none"}
	try:
		await asyncio.to_thread(list_triggerable_actions, passphrase)
	except grpc.RpcError as error:
		return {"state": "wrong" if error.code() == grpc.StatusCode.UNAUTHENTICATED else "off"}
	live = latest["game"].startswith("GAME_STATE_") and not latest["demo"]
	return {"state": "ok", "debug": latest["info"]["performance"] is not None if live else None}


@app.post("/api/setup/game")
async def post_setup_game(request: Request, choice: SetupGameRequest):
	require_api_token(request)
	p4k = Path(choice.p4k.strip())
	if p4k.name.lower() != "data.p4k" or not p4k.is_file():
		raise HTTPException(status_code=400, detail="Pick the game's Data.p4k")
	config_store.update_config({"game_p4k": str(p4k)})
	return setup_status()


@app.post("/api/setup/extract")
async def post_setup_extract(request: Request):
	require_api_token(request)
	p4k = config_store.load_config().get("game_p4k")
	with setup_lock:
		if setup_job["running"]:
			raise HTTPException(status_code=409, detail="Already extracting")
		if not p4k or not Path(p4k).is_file():
			raise HTTPException(status_code=409, detail="Choose the game folder first")
		setup_job.update(running=True, progress=None, error=None, missing=[])
	threading.Thread(target=run_extraction, args=(p4k,), daemon=True).start()
	return setup_status()


@app.get("/api/settings/passphrase")
async def get_settings_passphrase(request: Request):
	"""Only for the Settings view's Show button."""
	require_api_token(request)
	return {"passphrase": load_passphrase() or ""}


@app.post("/api/settings/new-token")
async def post_new_token(request: Request):
	global app_token
	require_api_token(request)
	app_token = secrets.token_urlsafe(24)
	config_store.update_config({"app_token": app_token})
	response = JSONResponse({"lan_url": f"http://{local_ipv4()}:8000/?token={app_token}", "token": app_token})
	response.set_cookie(TOKEN_COOKIE, app_token, httponly=True, samesite="strict")  # this device stays signed in
	return response


@app.post("/api/telemetry/reconnect")
async def post_reconnect(request: Request):
	"""Restart the game stream with the current passphrase, without restarting the server."""
	global passphrase
	require_api_token(request)
	if mock_mode:
		return {"ok": True}
	new_passphrase = load_passphrase()
	if not new_passphrase:
		raise HTTPException(status_code=400, detail="No telemetry passphrase set")
	passphrase = new_passphrase
	stop_demo()
	latest["game"] = "connecting"
	set_frames(telemetry_frames(passphrase, refused.set))
	return {"ok": True}


# ---- Demo (src/demo.py): a made-up trip for every view while the game isn't there ----

demo_task = None
demo_started = 0.0
before_demo = {}
demo_recorder = Recorder()  # without a file: only what the graphs and the activity list show
demo_whereabouts = star_map.Whereabouts()
demo_store = None  # its History page, made when first looked at; only in memory
last_frame_at = None  # when the real game last sent something


class DemoRequest(BaseModel):
	on: bool


async def play_demo():
	trackers = Trackers()
	trackers.prime(demo_started)
	demo_recorder.clear()
	demo_whereabouts.open(None)
	sequence, before = 0, 0.0
	while True:
		sequence += 1
		seconds = time.monotonic() - demo_started
		latest.update(frame_payload(demo_frame(seconds, sequence), trackers))
		latest.update({"frozen": False, "demo": True})
		demo_recorder.happened([(time.time(), kind, text) for kind, text in demo_log(before, seconds)])
		before = seconds
		demo_recorder.frame(latest, time.time(), "Demo")
		latest["graph"], latest["fps"] = demo_recorder.recent.news(), demo_recorder.fps.news()
		latest["activity"] = demo_recorder.activity.news(time.time())
		follow_place(demo_whereabouts)
		await broadcast(latest)
		await asyncio.sleep(0.05)


def stop_demo():
	"""Back to what was there before the demo. True when one was playing."""
	global demo_task, demo_store
	if not demo_task:
		return False
	demo_task.cancel()
	demo_task = demo_store = None
	latest.clear()
	latest.update(before_demo)
	return True


@app.post("/api/demo")
async def post_demo(request: Request, demo: DemoRequest):
	require_api_token(request)
	global demo_task, demo_started, before_demo
	if not demo.on:
		if stop_demo():
			await broadcast(latest)
	elif not demo_task:
		if last_frame_at is not None and time.monotonic() - last_frame_at < 5:
			raise HTTPException(status_code=409, detail="The game is running: the views show its data")
		before_demo = dict(latest)
		demo_started = time.monotonic()
		latest["demo"] = True
		demo_task = asyncio.create_task(play_demo())
	return {"demo": latest["demo"]}


class ScanAreaRequest(BaseModel):
	part: Literal["signature", "rock", "vtol"]
	area: list[Annotated[float, Field(ge=0, le=1)]] | None = Field(default=None, min_length=4, max_length=4)


@app.post("/api/scan/area")
async def post_scan_area(request: Request, change: ScanAreaRequest):
	"""Where to look for one part (fractions of the game's picture: left, top, right, bottom); null is automatic."""
	require_api_token(request)
	areas = config_store.scan_areas(config_store.load_config())
	areas.pop(change.part, None)
	if change.area:
		left, top, right, bottom = change.area
		if right - left < 0.008 or bottom - top < 0.008:
			raise HTTPException(status_code=400, detail="The area is too small")
		areas[change.part] = change.area
	config_store.update_config({"scan_areas": areas})
	read_screen_setting()
	return settings_view()


@app.post("/api/scan/try/{part}")
async def post_scan_try(request: Request, part: str):
	"""Read one picture of the game (raw body) with the part's area. The picture isn't kept."""
	require_api_token(request)
	if part not in SCAN_PARTS:
		raise HTTPException(status_code=404, detail="Unknown part")
	try:
		found = await asyncio.to_thread(try_out, await request.body(), part, scanner.areas.get(part), scanner.taught.get(part))
	except (ValueError, OSError, subprocess.SubprocessError):
		raise HTTPException(status_code=400, detail="Couldn't read this picture")
	return {"found": found}


@app.post("/api/scan/teach/{symbol}")
async def post_scan_teach(request: Request, symbol: Literal["vtol"], area: str, split: int):
	"""Learn a symbol. Body: a picture with it and one without, one after the other; split: the first one's length;
	area: the frame around it, four parts of the picture. Only the symbol is kept, not the pictures."""
	require_api_token(request)
	try:
		frame = [float(part) for part in area.split(",")]
	except ValueError:
		frame = []
	if len(frame) != 4 or not (0 <= frame[0] < frame[2] <= 1 and 0 <= frame[1] < frame[3] <= 1):
		raise HTTPException(status_code=400, detail="Draw a frame around the symbol")
	body = await request.body()
	if not 0 < split < len(body):
		raise HTTPException(status_code=400, detail="Two pictures are needed")
	try:
		learned = await asyncio.to_thread(teach, body[:split], body[split:], frame)
	except (ValueError, OSError, subprocess.SubprocessError):
		raise HTTPException(status_code=400, detail="Couldn't read these pictures")
	if "problem" in learned:
		return {"problem": learned["problem"]}
	config = config_store.load_config()
	taught, areas = config_store.taught_symbols(config), config_store.scan_areas(config)
	taught[symbol] = learned["symbol"]
	x, y = learned["place"]
	if symbol not in areas or not (areas[symbol][0] < x < areas[symbol][2] and areas[symbol][1] < y < areas[symbol][3]):
		# A taught symbol is looked for in a frame: around its place, with room for the HUD's movement.
		high = learned["symbol"]["size"] * 4
		wide = high * (9 / 16)
		areas[symbol] = [round(value, 4) for value in (max(0, x - wide), max(0, y - high), min(1, x + wide), min(1, y + high))]
	config_store.update_config({"taught_symbols": taught, "scan_areas": areas})
	read_screen_setting()
	return {"settings": settings_view()}


@app.post("/api/scan/forget/{symbol}")
async def post_scan_forget(request: Request, symbol: Literal["vtol"]):
	require_api_token(request)
	taught = config_store.taught_symbols(config_store.load_config())
	taught.pop(symbol, None)
	config_store.update_config({"taught_symbols": taught})
	read_screen_setting()
	return settings_view()


class ScanRequest(BaseModel):
	signature: int | None = Field(default=None, ge=1000, le=999999)


@app.post("/api/scan")
async def post_scan(request: Request, scan: ScanRequest):
	"""A signature typed in by hand; null clears it."""
	require_api_token(request)
	scanner.set(scan.signature, typed=True)
	if not latest["demo"]:
		latest["info"] = {"you": {}, "ship": {}, **(latest.get("info") or {}), "scan": scanner.info()}  # also before the game's first frame
		await broadcast(latest)
	return {"scan": scanner.info()}


@app.get("/api/telemetry")
async def get_telemetry(request: Request):
	require_api_token(request)
	return latest


@app.get("/api/overlay/layout")
async def get_overlay_layout(request: Request):
	require_api_token(request)
	if LAYOUT_PATH.exists():
		try:
			with LAYOUT_PATH.open("r", encoding="utf-8") as layout_file:
				layouts = json.load(layout_file)
			return layouts.get("overlay-hud", DEFAULT_OVERLAY_LAYOUT)
		except (OSError, json.JSONDecodeError):
			pass
	return DEFAULT_OVERLAY_LAYOUT


@app.post("/api/overlay/layout")
async def post_overlay_layout(request: Request, layout: LayoutRequest):
	require_api_token(request)
	layout.view = "overlay-hud"
	saved = layout.model_dump()
	return save_layout(saved)


@app.post("/api/overlay/layout/reset")
async def reset_overlay_layout(request: Request):
	require_api_token(request)
	layout = json.loads(json.dumps(DEFAULT_OVERLAY_LAYOUT))
	return save_layout(layout)


def control_view():
	running = hud_last_seen is not None and time.monotonic() - hud_last_seen < HUD_RUNNING_SECONDS
	return {**hud_control, "choosing_key": time.monotonic() < choosing_key_until, "running": running, "viewport": overlay_viewport, "overlay_version": overlay_version}


@app.get("/api/hud/control")
async def get_hud_control(request: Request):
	require_api_token(request)
	return control_view()


@app.post("/api/hud/heartbeat")
async def post_hud_heartbeat(request: Request):
	"""The running overlay process reports itself about once a second (the Overlay tab's "running")."""
	require_api_token(request)
	global hud_last_seen
	hud_last_seen = time.monotonic()
	return {"ok": True}


@app.post("/api/overlay/screenshot/{page}")
async def post_overlay_screenshot(request: Request, page: str):
	"""A picture of the game window from the HUD (raw PNG body), for the page the game showed."""
	require_api_token(request)
	if not page_of(OVERLAY_PREFIX + page):
		raise HTTPException(status_code=404, detail="Unknown page")
	try:
		screenshots.save(page, await request.body())
	except (OSError, ValueError):
		raise HTTPException(status_code=400, detail="Not an image")
	hud_control["pictures"] = hud_control.get("pictures", 0) + 1
	return {"ok": True}


@app.get("/api/overlay/screenshot/{page}")
async def get_overlay_screenshot(request: Request, page: str, small: int = 0):
	require_api_token(request)
	path = screenshots.path_for(page, bool(small)) if page_of(OVERLAY_PREFIX + page) else None
	if path is None:
		raise HTTPException(status_code=404, detail="No picture yet")
	return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-store"})


@app.get("/api/overlay/screenshot-newest")
async def get_newest_screenshot(request: Request):
	"""The picture taken last, for whichever page the game showed."""
	require_api_token(request)
	path = screenshots.newest()
	if path is None:
		raise HTTPException(status_code=404, detail="No picture yet")
	return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-store"})


@app.post("/api/overlay/viewport")
async def post_overlay_viewport(request: Request, viewport: ViewportRequest):
	"""The in-game overlay page's own size in CSS px (display scaling included): the preview's size."""
	require_api_token(request)
	global overlay_viewport
	overlay_viewport = [viewport.width, viewport.height]
	return {"viewport": overlay_viewport}


@app.post("/api/hud/control")
async def post_hud_control(request: Request, control: HudControlRequest):
	require_api_token(request)
	if control.quit is not None:
		hud_control["quit"] = control.quit
	if control.visible is not None:
		hud_control["visible"] = control.visible
	if control.editing is not None:
		hud_control["editing"] = control.editing
		if control.editing:
			hud_control["visible"] = True
	if control.screenshot is not None:
		hud_control["screenshot"] = control.screenshot
	if control.camera_reset is not None:
		hud_control["camera_reset"] = control.camera_reset
	if control.choosing_key is not None:
		global choosing_key_until
		choosing_key_until = time.monotonic() + CHOOSING_KEY_SECONDS if control.choosing_key else 0.0
	return control_view()


@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
	require_api_token(request)
	return web_page("index.html", request)


@app.get("/overlay", response_class=HTMLResponse)
async def overlay_page(request: Request):
	"""The in-game overlay's page, for its Electron window (src/overlay_window.py)."""
	require_api_token(request)
	return web_page("overlay.html", request)


@app.get("/touch", response_class=HTMLResponse)
async def touch_page(request: Request):
	"""Buttons, info or both next to each other, for the window on a touchscreen (app/touch_window.js)."""
	require_api_token(request)
	return web_page("touch.html", request)


@app.get("/web/{path:path}")
async def web_asset(request: Request, path: str):
	require_api_token(request)
	file = web_file(path)
	if not file:
		raise HTTPException(status_code=404, detail="Not found")
	return FileResponse(file, headers={"Cache-Control": "no-cache"})


@app.get("/api/button-states")
async def get_button_states(request: Request):
	require_api_token(request)
	return {"sources": STATE_SOURCES}


@app.get("/api/icons")
async def get_icons(request: Request):
	require_api_token(request)
	return {"icons": list_icons(icon_dir())}


@app.get("/icons/{name}.png")
async def get_icon(request: Request, name: str):
	require_api_token(request)
	path = icon_path(icon_dir(), name)
	if not path:
		raise HTTPException(status_code=404, detail="No such icon")
	return FileResponse(path, media_type="image/png", headers={"Cache-Control": "max-age=86400"})


MOCK_ACTIONS_PATH = RESOURCES / "src" / "mock_actions.json"  # the game's action list, captured 2026-12-20


def describe_actions(actions):
	"""Add the readable name, group and library icon to the game's action list."""
	for action in actions:
		action["label"] = action_label(action["action_name"])
		action["group"] = group_label(action.get("category"))
		action["icon"] = action_icon(action["action_name"])
	return actions


@app.get("/api/actions")
async def get_actions(request: Request):
	require_api_token(request)
	if mock_mode:
		return {"actions": describe_actions(json.loads(MOCK_ACTIONS_PATH.read_text(encoding="utf-8")))}
	if not passphrase:
		raise HTTPException(status_code=503, detail="No telemetry passphrase set: enter it in Settings → Game connection")
	try:
		actions = await asyncio.to_thread(list_triggerable_actions, passphrase)
		return {"actions": describe_actions(actions)}
	except grpc.RpcError as error:
		raise HTTPException(status_code=503, detail=grpc_error(error))


leaving = asyncio.Lock()  # a second tap waits for the first


async def leave_mode(mode_id, send):
	async with leaving:
		if latest.get("states", {}).get(mode_id) != "on":  # left meanwhile
			return {"status": "TRIGGER_GAME_ACTION_STATUS_OK", "message": ""}
		before = seat_mode.now

		async def status_of(action):
			return (await send(action))["status"]

		done = await seat_mode.leave(status_of)
		print(f"left {before}: {done}, now {seat_mode.now}", flush=True)
	if not done:
		raise HTTPException(status_code=409, detail="The game stayed in this mode: use its own key to leave it")
	return {"status": "TRIGGER_GAME_ACTION_STATUS_OK", "message": ""}


@app.post("/api/actions/trigger")
async def post_trigger(request: Request, trigger: TriggerRequest):
	require_api_token(request)
	if mock_mode or latest["demo"]:  # the demo never presses anything in the game
		return {
			"status": "TRIGGER_GAME_ACTION_STATUS_OK",
			"message": "mock action triggered",
		}
	if not passphrase:
		raise HTTPException(status_code=503, detail="No telemetry passphrase set: enter it in Settings → Game connection")
	async def send(action_name, hold_ms=0):
		started = time.perf_counter()
		result = await asyncio.to_thread(trigger_game_action, passphrase, action_name, hold_ms)
		print(f"trigger {action_name} hold={hold_ms}ms -> {result['status']} in {(time.perf_counter() - started) * 1000:.0f} ms", flush=True)
		return result

	try:
		if trigger.leave:
			return await leave_mode(trigger.leave, send)
		result = await send(trigger.action_name, trigger.hold_ms)
		if result["status"] != "TRIGGER_GAME_ACTION_STATUS_OK":
			raise HTTPException(status_code=409, detail=TRIGGER_MESSAGES.get(result["status"]) or result["message"] or "The game couldn't do that")
		return result
	except grpc.RpcError as error:
		raise HTTPException(status_code=503, detail=grpc_error(error))


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
	if lan_enabled:
		token = websocket.query_params.get("token", "")
		if not secrets.compare_digest(token, app_token):
			await websocket.close(code=1008)
			return
	await websocket.accept()
	clients.add(websocket)
	try:
		await websocket.send_json(latest)
		while True:
			await websocket.receive_text()
	except WebSocketDisconnect:
		pass
	finally:
		clients.discard(websocket)


async def broadcast(payload):
	for websocket in tuple(clients):
		try:
			await websocket.send_json(payload)
		except Exception:
			clients.discard(websocket)


frames_generation = 0


refused = threading.Event()  # the game said the passphrase is wrong (client.telemetry_frames)


async def say_refused():
	"""Until a new passphrase is entered."""
	refused.clear()
	before_demo["game"] = "wrong passphrase"  # what the end of a demo goes back to
	if not latest["demo"]:
		latest["game"] = "wrong passphrase"
		await broadcast(latest)


def set_frames(new_frames):
	"""Switch the stream to another frame source (a new passphrase, tests)."""
	global frames, frames_generation
	frames = new_frames
	refused.clear()
	frames_generation += 1


async def stream_frames():
	global last_frame_at
	generation = None
	iterator = iter(())
	last_sequence = None
	last_increase = time.monotonic()
	frozen = False

	while True:
		if generation != frames_generation:
			generation = frames_generation
			iterator = iter(frames)
			last_sequence = None
			frozen = False
		try:
			frame = await asyncio.to_thread(next, iterator, None)
		except Exception as error:
			print(f"Stream error: {error}")
			await asyncio.sleep(3)
			continue

		if frame is None or generation != frames_generation:
			if refused.is_set() and generation == frames_generation:
				await say_refused()
			await asyncio.sleep(0.05)
			continue

		now = last_frame_at = time.monotonic()
		stop_demo()  # the real game is here
		sequence = frame.header.sequence
		if last_sequence is None:
			last_sequence = sequence
			last_increase = now
		elif sequence != last_sequence:  # lower: the game restarted and counts from zero again
			last_sequence = sequence
			last_increase = now
			frozen = False
		elif not frozen and now - last_increase >= 3:
			frozen = True
			print("stream frozen")

		latest.update(frame_payload(frame))
		log_game_state(latest)
		latest["frozen"] = frozen
		if mock_mode or play_time.looked:  # until then nobody knows which session goes on
			if not mock_mode:
				note_firing(frame)
				recorder.happened(log_events.take(time.time()))
				received = [log_events.blueprints.popleft() for _ in range(len(log_events.blueprints))]
				if received:
					blueprints.add(received)
			recorder.frame(latest, time.time(), frame.actor.state.player_name if frame.HasField("actor") else "", play_time.found)
			latest["graph"], latest["fps"] = recorder.recent.news(), recorder.fps.news()
			latest["activity"] = recorder.activity.news(time.time())
			follow_place(whereabouts)
		afk_timer.set_game_state(latest["game"], now)
		scanner.want(scan_jobs(), latest["vehicle_name"])
		await broadcast(latest)


def run(mock=False, port=8000):
	global passphrase, mock_mode, lan_enabled
	mock_mode = mock
	if not mock:
		balance_tracker.load(app_paths.data_dir() / "session.json")
		recorder.open(app_paths.history_path(), config_store.setting(config_store.load_config(), "history_limit_mb"))
		read_history_setting()
		recorder.remember(time.time())
		blueprints.open(app_paths.blueprints_path())
		whereabouts.open(app_paths.last_place_path())
		latest["map"] = whereabouts.news()
		star_map_at_start()
		latest["activity"] = recorder.activity.news(time.time())
	lan_enabled = config_store.env_true(os.environ, "SC_LAN_ENABLED") or config_store.load_config().get("lan_enabled") is True
	load_app_token()
	read_screen_setting()
	if mock:
		set_frames(mock_frames())
	else:
		passphrase = load_passphrase()
		if not passphrase:
			latest["game"] = "missing passphrase"
			print("Missing passphrase: set SC_PASSPHRASE or add config.json with a passphrase")
			set_frames(())
		else:
			latest["game"] = "connecting"
			set_frames(telemetry_frames(passphrase, refused.set))

	host = "0.0.0.0" if lan_enabled else "127.0.0.1"
	if lan_enabled:
		print(f"LAN access enabled: http://{local_ipv4()}:{port}/?token={app_token}")
	else:
		print(f"LAN access off: http://127.0.0.1:{port}/")
	uvicorn.run(app, host=host, port=port)


def main(argv=None):
	parser = argparse.ArgumentParser()
	parser.add_argument("--mock", action="store_true")
	parser.add_argument("--port", type=int, default=8000)
	args = parser.parse_args(argv)

	run(mock=args.mock, port=args.port)


if __name__ == "__main__":
	main()
