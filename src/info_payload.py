"""The Info view's data from one telemetry frame: ship, quantum travel, weapons, you, contract, performance.

Pure: a frame in, a JSON-ready dict out. Anything the game didn't send is None (or []).
The trackers (contract, damage, vitals, food and water time left, balance) keep state across frames; the server owns them.
"""
import json
import re
from collections import deque

from sc.game.telemetry.v1 import types_pb2

ANNUNCIATORS = [
	("pwr", "Power"), ("wpn", "Weapons"), ("thr", "Thrusters"), ("shld", "Shields"), ("cool", "Cooling"),
	("qdrv", "Quantum"), ("radr", "Radar"), ("prox", "Proximity"), ("hit", "Hit"), ("misl", "Missile"),
]
_A = types_pb2.VehicleAnnunciator
WARNING_LEVELS = {
	_A.ANNUNCIATOR_STATE_MINOR_FLASHING: ("minor", True),
	_A.ANNUNCIATOR_STATE_MINOR_ON: ("minor", False),
	_A.ANNUNCIATOR_STATE_MAJOR_FLASHING: ("major", True),
	_A.ANNUNCIATOR_STATE_MAJOR_ON: ("major", False),
}
LIGHT_STATES = {
	_A.ANNUNCIATOR_STATE_NOMINAL: ("nominal", False),
	_A.ANNUNCIATOR_STATE_OFF: ("off", False),
	**WARNING_LEVELS,
}
QUANTUM_STATES = {
	types_pb2.QUANTUM_TRAVEL_STATE_OFF: "off",
	types_pb2.QUANTUM_TRAVEL_STATE_IDLE: "idle",
	types_pb2.QUANTUM_TRAVEL_STATE_ALIGNING: "aligning",
	types_pb2.QUANTUM_TRAVEL_STATE_TRAVELING: "traveling",
	types_pb2.QUANTUM_TRAVEL_STATE_COOLDOWN: "cooldown",
}
MASTER_MODES = {
	types_pb2.VEHICLE_MASTER_MODE_NAVIGATION: "nav",
	types_pb2.VEHICLE_MASTER_MODE_SCM: "scm",
	types_pb2.VEHICLE_MASTER_MODE_STEALTH: "stealth",
}
DOOR_OPEN = {
	types_pb2.VehicleDoorState.DOOR_OPEN_STATE_OPENED: "open",
	types_pb2.VehicleDoorState.DOOR_OPEN_STATE_CLOSED: "closed",
}
VEHICLE_TYPES = {
	types_pb2.VEHICLE_TYPE_SPACESHIP: "spaceship",
	types_pb2.VEHICLE_TYPE_GROUND: "ground",
	types_pb2.VEHICLE_TYPE_GRAVLEV: "gravlev",
	types_pb2.VEHICLE_TYPE_BOAT: "boat",
}
DEPLOYMENT = {
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED: "retracted",
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYING: "deploying",
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED: "deployed",
	types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTING: "retracting",
}
# Flight assists: payload key -> VehicleFlightSettings field (an Availability: enabled = the ship has it, active = on).
ASSISTS = {"coupled": "ifcs_coupled", "cruise": "ifcs_cruise_mode", "esp": "ifcs_esp", "g_safe": "ifcs_g_safe",
	"speed_limiter": "ifcs_speed_limiter", "proximity_assist": "ifcs_proximity_assist",
	"gravity_compensation": "ifcs_gravity_compensation"}
POWER_GROUPS = ["powerplants", "engines", "weapons", "coolers", "life_support", "gravity_generators", "sensors",
	"shield_generators", "shield_emitters"]
# Weapon class names look like "BEHR_LaserCannon_S5_990988684288": maker code, type, size, entity id.
WEAPON_MAKERS = {
	"BEHR": "Behring", "KLWE": "Klaus & Werner", "AMRS": "Amon & Reese", "GATS": "Gallenson", "APAR": "Apocalypse Arms",
	"KRIG": "Kruger", "MXOX": "MaxOx", "HRST": "Hurston", "ESPR": "Esperia", "PRAR": "Preacher", "JOKR": "Joker",
	"TOAG": "Torral", "NOVP": "NovaPyre", "WEIP": "Wei-Tek", "BANU": "Banu", "VNCL": "Vanduul", "XNAA": "Xi'an",
	"TALN": "Talon", "THER": "Thermyte", "FSKI": "FireStorm", "VLTN": "Vaporized",
}


def gauge_fraction(gauge):
	"""current / max as 0..1, or None when the game sends no max."""
	if gauge.max <= 0:
		return None
	return max(0.0, min(1.0, gauge.current / gauge.max))


def optional(message, field):
	return getattr(message, field) if message.HasField(field) else None


def height_above_ground(meters):
	"""The radar altitude, or None: with nothing below, the game sends 0 or the largest number there is (seen in quantum)."""
	return meters if 0 < meters < 1e7 else None


def seat_text(locomotion, crew_role):
	if locomotion == types_pb2.ACTOR_LOCOMOTION_STATE_ON_FOOT:
		return "On foot"
	if locomotion == types_pb2.ACTOR_LOCOMOTION_STATE_EVA:
		return "In space (EVA)"
	if locomotion == types_pb2.ACTOR_LOCOMOTION_STATE_SEATED:
		if crew_role == types_pb2.ACTOR_CREW_ROLE_PILOT:
			return "Pilot seat"
		if crew_role == types_pb2.ACTOR_CREW_ROLE_GUNNER:
			return "Turret"
		return "Crew seat"
	return None


# In a ground vehicle the game sends no vehicle data at all, only the seat's name, such as
# "ANVL_Spartan_SCItem_Seat_Driver_1014937947637" (checked live 2026-12-23).
GROUND_CLASSES = ("anvl_auxilia", "anvl_ballista", "anvl_centurion", "anvl_spartan", "argo_csv", "drak_mule", "grin_mdc", "grin_mxc", "grin_ptv", "grin_roc", "grin_stv",
	"grin_utv", "misc_raptor", "rsi_lynx", "rsi_ursa", "tmbl_cyclone", "tmbl_nova", "tmbl_storm")


def seat_vehicle_type(seat_name):
	"""The vehicle's type as its seat tells it: "ground", or None when the seat doesn't say."""
	seat = seat_name.lower()
	return "ground" if seat.startswith(tuple(name + "_" for name in GROUND_CLASSES)) or "seat_driver" in seat else None


def ship_info(frame):
	ship = {"name": None, "manufacturer": None, "type": None, "health": None, "shield_level": None, "shield_faces": [],
		"hydrogen_fuel": None, "quantum_fuel": None, "warnings": [], "lights": [], "boost": None, "power": None, "mode": None, "doors": None}
	if not frame.HasField("vehicle"):
		ship["type"] = seat_vehicle_type(frame.actor.state.seat_name)
		return ship
	state = frame.vehicle.state
	ship["name"] = state.name or None
	ship["type"] = VEHICLE_TYPES.get(state.type)
	if state.HasField("doors"):
		ship["doors"] = DOOR_OPEN.get(state.doors.open_state)
	if state.HasField("power"):
		ship["power"] = {group: getattr(state.power, group) for group in POWER_GROUPS}
	if state.HasField("master_mode"):
		ship["mode"] = {"mode": MASTER_MODES.get(state.master_mode.mode), "spooled": state.master_mode.spooled}
	ship["manufacturer"] = state.manufacturer or None
	ship["health"] = optional(state, "health")
	if state.HasField("shields"):
		ship["shield_level"] = state.shields.level
		ship["shield_faces"] = list(state.shields.faces)
	if state.HasField("flight") and state.flight.HasField("instruments"):
		ship["quantum_fuel"] = optional(state.flight.instruments, "quantum_fuel")
		# hydrogen_fuel can't say "not sent" (it reads 0), so trust it only when the fuel gauges came at all
		hydrogen = state.flight.instruments.hydrogen_fuel
		ship["hydrogen_fuel"] = hydrogen if hydrogen or ship["quantum_fuel"] is not None else None
		boost = state.flight.instruments.boost
		ship["boost"] = {"engaged": boost.engaged, "output": boost.output, "reserves": boost.reserves, "critical": boost.critical}
	if state.HasField("annunciators"):
		for key, label in ANNUNCIATORS:
			level = WARNING_LEVELS.get(getattr(state.annunciators, key))
			if level:
				ship["warnings"].append({"id": key, "label": label, "level": level[0], "flashing": level[1]})
			light = LIGHT_STATES.get(getattr(state.annunciators, key), (None, False))
			ship["lights"].append({"id": key, "label": label, "state": light[0], "flashing": light[1]})
	return ship


def quantum_info(frame):
	if not frame.HasField("vehicle") or not frame.vehicle.state.HasField("quantum_travel"):
		return None
	travel = frame.vehicle.state.quantum_travel
	return {
		"state": QUANTUM_STATES.get(travel.state),
		"spool": travel.spool_ratio,
		"calibration": travel.calibration_ratio,
		"destination": travel.destination.display_name if travel.HasField("destination") else None,
		"eta_seconds": optional(travel, "eta_seconds"),
		"remaining_m": optional(travel, "remaining_distance_m"),
	}


def you_info(frame):
	you = {"seat": None, "health": None, "oxygen": None, "hunger": None, "thirst": None, "body_temperature": None,
		"location": None, "location_parent": None, "places": [], "jurisdiction": None, "armistice": None, "crime_stat": None, "uec": None,
		"heart_rate": None, "gravity": None, "pressure": None, "intoxication": None,
		"outside_temperature": None, "radiation": None, "breathable": None}
	if not frame.HasField("actor"):
		return you
	actor = frame.actor
	you["seat"] = seat_text(actor.state.locomotion, actor.state.crew_role)
	vitals = actor.vitals
	you["health"] = gauge_fraction(vitals.health)
	you["oxygen"] = gauge_fraction(vitals.oxygen)
	you["hunger"] = gauge_fraction(vitals.hunger)
	you["thirst"] = gauge_fraction(vitals.thirst)
	if vitals.HasField("body_temperature"):
		you["body_temperature"] = vitals.body_temperature.current
	you["heart_rate"] = vitals.heart_rate
	you["gravity"] = vitals.gravity
	you["pressure"] = vitals.pressure
	you["intoxication"] = vitals.intoxication_level
	if actor.HasField("environment"):
		environment = actor.environment
		you["outside_temperature"] = environment.external_temperature
		you["radiation"] = environment.ambient_radiation_rate
		you["breathable"] = environment.breathable_atmosphere
	if actor.state.HasField("location"):
		location = actor.state.location
		names = [name.display_name for name in location.hierarchy if name.display_name]
		you["places"] = [[name.id, name.display_name] for name in location.hierarchy if name.display_name]  # outermost first
		you["location"] = names[-1] if names else None
		you["location_parent"] = names[-2] if len(names) > 1 else None
		you["jurisdiction"] = location.jurisdiction.display_name if location.HasField("jurisdiction") else None
		you["armistice"] = location.armistice_zone
	you["crime_stat"] = actor.state.crime_stat
	you["uec"] = actor.state.uec_balance
	return you


def contract_title(title):
	"""The game's title without its [rep tiers] / [BP] brackets and trailing asterisk."""
	title = re.sub(r"\[[^\]]*\]", "", title or "").replace("\u00a0", " ").rstrip(" *")
	return re.sub(r"\s+", " ", title).strip() or None


def contract_info(frame):
	if not frame.HasField("actor") or not frame.actor.state.HasField("tracked_contract"):
		return None
	contract = frame.actor.state.tracked_contract
	if not contract.HasField("details"):
		return None
	details = contract.details
	return {
		"title": contract_title(details.title),
		"giver": details.giver_name or None,
		"objective": details.current_objective.text if details.HasField("current_objective") else None,
		"done": details.objectives_completed,
		"total": details.objectives_total,
		"ends_at_unix_ms": optional(details, "ends_at_unix_ms"),
	}


class ContractTracker:
	"""The tracked contract across frames. The game sends its details once per revision (in the first frame of that
	revision or shortly after) and leaves them unset afterwards: keep the last details received for that revision."""

	def __init__(self):
		self.revision = None
		self.contract = None

	def update(self, frame):
		if not frame.HasField("actor") or not frame.actor.state.HasField("tracked_contract"):
			self.revision = self.contract = None
			return None
		tracked = frame.actor.state.tracked_contract
		if tracked.HasField("details"):
			self.revision, self.contract = tracked.revision, contract_info(frame)
		elif tracked.revision != self.revision:
			self.revision = self.contract = None  # a new revision whose details haven't arrived yet
		return self.contract


class DamageTracker:
	"""Real hits, from drops in the shield faces or the hull between frames (the game's HIT light means only "under
	fire": it also lights on near misses). Shield drains while the shields are off (SHLD off, NAV mode) don't count,
	and a change of ship or face layout starts over. Returns the last hit: how long ago, which faces, whether the
	hull took damage."""

	HULL_SHOW_S = 2.0  # how long each side's hit stays in view (the hull often moves only once in a burst)

	def __init__(self, clock=None):
		import time
		self.clock = clock or time.monotonic
		self.ship = self.faces = self.health = None
		self.last = None  # (time, faces hit, hull hit)
		self.hull_at = None  # the last hull hit, and below each face's last hit: each stays in view on its own,
		self.face_at = {}  # so hits from two sides (or shield hits after a hull hit) don't replace each other

	def update(self, ship):
		now = self.clock()
		faces, health = list(ship.get("shield_faces") or []), ship.get("health")
		shields_off = any(light["id"] == "shld" and light["state"] == "off" for light in ship.get("lights") or [])
		if ship.get("name") != self.ship or self.faces is None or len(faces) != len(self.faces):
			self.ship, self.last, self.hull_at, self.face_at = ship.get("name"), None, None, {}
		else:
			drops = [old - new for old, new in zip(self.faces, faces)]
			hit_faces = [] if shields_off else [i for i, drop in enumerate(drops) if drop > 0.001]
			# All faces dropping by the same amount is a drain (shields switching off: the first drop comes a frame
			# before SHLD goes off), not a hit.
			if len(faces) > 1 and len(hit_faces) == len(faces) and max(drops) - min(drops) < 0.005:
				hit_faces = []
			hull_hit = health is not None and self.health is not None and health < self.health - 0.0001
			if hit_faces or hull_hit:
				self.last = (now, hit_faces, hull_hit)
			if hull_hit:
				self.hull_at = now
			for i in hit_faces:
				self.face_at[i] = now
		self.faces, self.health = faces, health
		if not self.last or not ship.get("name"):
			return None
		at = self.last[0]
		hit_faces = sorted(i for i, t in self.face_at.items() if now - t < self.HULL_SHOW_S)
		hull_hit = self.hull_at is not None and now - self.hull_at < self.HULL_SHOW_S
		return {"age_ms": round((now - at) * 1000), "faces": hit_faces, "hull": hull_hit}


class VitalsTracker:
	"""Your own state on foot, from the health value across frames (checked live 2026-12-20): it changes at most about
	once a second on hits; healing raises it in small fast steps; bleeding lowers it by about 0.02 % a second.
	Health 0 is downed (the DOWNED event doesn't always come); dead only with a DEAD event, or when the frames stop for
	a while during it (the telemetry stream restarts on death). Both last until health comes back."""

	HIT_DROP = 0.01      # a drop of 1 % or more in one update is a hit
	SHOW_S = 2.0         # a hit stays in view this long
	TREND_S = 3.0        # bleeding / healing: a matching change within this time
	GAP_S = 3.0          # no frames this long while downed: the stream restarted, you died

	def __init__(self, clock=None):
		import time
		self.clock = clock or time.monotonic
		self.health = None
		self.hit = None      # (time, amount lost as a fraction)
		self.bleed_at = self.heal_at = None
		self.down = None     # "downed" or "dead"
		self.seen = None     # time of the last update

	def update(self, health, events=()):
		now = self.clock()
		gap = self.seen is not None and now - self.seen > self.GAP_S
		self.seen = now
		if gap and self.down == "downed":
			self.down = "dead"
		if "GAME_EVENT_TYPE_ACTOR_DOWNED" in events:
			self.down = "downed"
		if "GAME_EVENT_TYPE_ACTOR_DEAD" in events:
			self.down = "dead"
		if health is None:
			return None
		if health <= 0:
			if self.down is None and self.health is not None and self.health > 0:
				self.down = "downed"  # the DOWNED event doesn't always come (checked live 2026-12-20)
			self.health = health
			self.hit = self.bleed_at = self.heal_at = None
			return {"down": self.down}
		if self.down:
			self.down = None
		if self.health is not None and self.health > 0:
			change = health - self.health
			if change <= -self.HIT_DROP:
				self.hit = (now, -change)
			elif change < -0.00005:
				self.bleed_at = now
			elif change > 0.00005:
				self.heal_at = now
				self.bleed_at = None
		self.health = health
		hit = self.hit if self.hit and now - self.hit[0] < self.SHOW_S else None
		return {
			"down": None,
			"hit_ms": round((now - hit[0]) * 1000) if hit else None,
			"hit_amount": round(hit[1], 4) if hit else None,
			"bleeding": self.bleed_at is not None and now - self.bleed_at < self.TREND_S,
			"healing": self.heal_at is not None and now - self.heal_at < self.TREND_S,
		}


def weapon_parts(class_name):
	"""BEHR_LaserCannon_S5_990988684288 -> ("Behring", "Laser Cannon", 5). Unknown maker codes come back as-is;
	no size part: None."""
	parts = [part for part in (class_name or "").split("_") if part and not part.isdigit()]
	if not parts:
		return None, "Weapon", None
	maker = WEAPON_MAKERS.get(parts[0].upper(), parts[0])
	rest, size = parts[1:], None
	if rest and re.fullmatch(r"[Ss]\d+", rest[-1]):
		size = int(rest.pop()[1:])
	kind = " ".join(re.sub(r"(?<=[a-z])(?=[A-Z])", " ", part) for part in rest) or "Weapon"
	return maker, kind, size


def weapon_name(class_name):
	"""BEHR_LaserCannon_S5_990988684288 -> Behring Laser Cannon S5. Unknown shapes come back cleaned up."""
	maker, kind, size = weapon_parts(class_name)
	if maker is None:
		return class_name or "Weapon"
	return " ".join([maker, kind] + ([f"S{size}"] if size is not None else []))


def weapons_info(frame):
	"""Fitted weapons grouped by name (count, ready, powered, in the active group) and countermeasure charges."""
	if not frame.HasField("weapons"):
		return None
	weapons = frame.weapons
	groups = {}
	for weapon in weapons.weapons:
		name = weapon_name(weapon.name)
		maker, kind, size = weapon_parts(weapon.name)
		group = groups.setdefault(name, {"name": name, "maker": maker, "type": kind, "size": size,
			"count": 0, "ready": 0, "powered": 0, "in_group": 0})
		group["count"] += 1
		group["ready"] += weapon.ready_to_fire
		group["powered"] += weapon.is_powered
		group["in_group"] += weapon.contained_in_preset
	countermeasures = {"decoy": None, "noise": None}
	for pod in weapons.countermeasures:
		kind = {types_pb2.Countermeasures.COUNTERMEASURE_TYPE_DECOY: "decoy", types_pb2.Countermeasures.COUNTERMEASURE_TYPE_NOISE: "noise"}.get(pod.type)
		if kind:
			countermeasures[kind] = (countermeasures[kind] or 0) + pod.amount
	return {"group": weapons.preset_name or None, "weapons": list(groups.values()), "countermeasures": countermeasures}


def performance_info(frame):
	"""Game, network and server performance; only while the game's telemetry debug info is on."""
	if not frame.HasField("game") or not frame.game.HasField("debug"):
		return None
	debug = frame.game.debug
	network = debug.network if debug.HasField("network") else None
	server = debug.server if debug.HasField("server") else None
	vram = debug.vram if debug.HasField("vram") else None
	return {
		"fps": debug.fps, "frame_ms": debug.frame_time_ms, "main_ms": debug.main_thread_ms,
		"render_ms": debug.render_thread_ms, "gpu_ms": optional(debug, "gpu_ms"),
		"vram_used_mb": vram.used_mb if vram else None, "vram_budget_mb": vram.budget_mb if vram else None,
		"ping_ms": network.ping_ms if network else None, "loss_percent": network.packet_loss_percent if network else None,
		"in_bps": network.bits_per_second_in if network else None, "out_bps": network.bits_per_second_out if network else None,
		"server_fps": server.fps if server else None, "server_max_ms": server.max_frame_time_ms if server else None,
		"hitches": server.hitch_count if server else None,
		"shard": optional(debug, "shard_name") or optional(debug, "shard_id"),
	}


class BalanceTracker:
	"""How much the aUEC balance changed in this play session.

	A session is one of the game's (src/game_log.py, from its log): a crash, a server change or a restart of Starboard
	doesn't reset it. Without a log it goes on until no balance came for SESSION_GAP_S. It starts with the first balance
	seen, or with the last one of the time before when Starboard saw the game to its end then: the balance is still the
	same at the next start. For that it is kept in a small file (path; None keeps it in memory only, as in tests and
	with mock data).
	The game sends 0 before it knows the balance: 0 never starts a session and shows no change."""
	SESSION_GAP_S = 30 * 60
	SAVE_EVERY_S = 60
	SAW_THE_END_S = 120  # the last save is this near the game's end

	def __init__(self, path=None):
		self.path = path
		self.session = None  # {"player", "start", "began", "seen", "last", "game"}
		self.saved_at = None

	def load(self, path):
		self.path = path
		try:
			data = json.loads(path.read_text(encoding="utf-8"))
			self.session = {"player": str(data["player"]), "start": int(data["start"]), "seen": float(data["seen"]),
				"began": float(data.get("began", data["seen"])),  # files from before 0.4.0 have none of these
				"last": int(data.get("last") or 0), "game": data.get("game")}
		except (OSError, ValueError, KeyError, TypeError):
			self.session = None

	def update(self, balance, player, now_s, game=None):
		"""The change since the session began, or None while it isn't known. now_s: seconds since the epoch; game: the
		game_log.Session, or None without a log."""
		if not balance or not player:
			return None
		session = self.session
		if not session or session["player"] != player or not self._goes_on(session, now_s, game):
			carried = session and session["player"] == player and session["last"] and game and game.last_end \
				and game.last_end - self.SAW_THE_END_S <= session["seen"] <= game.begin
			session = self.session = {"player": player, "start": session["last"] if carried else balance, "began": now_s, "seen": now_s}
			self.saved_at = None
		if session.get("last") != balance:
			self.saved_at = None
		session["seen"], session["last"] = now_s, balance
		session["game"] = game.begin if game else session.get("game")
		if self.saved_at is None or now_s - self.saved_at >= self.SAVE_EVERY_S:
			self._save(now_s)
		return balance - session["start"]

	def _goes_on(self, session, now_s, game):
		if game and session.get("game"):
			return abs(session["game"] - game.begin) < 1
		if game and game.begin <= session["seen"] <= now_s:
			return True
		return 0 <= now_s - session["seen"] <= self.SESSION_GAP_S

	def minutes(self, now_s):
		"""How long this play session has lasted, or None before it began."""
		return (now_s - self.session["began"]) / 60 if self.session else None

	def _save(self, now_s):
		self.saved_at = now_s
		if not self.path:
			return
		try:
			self.path.write_text(json.dumps(self.session), encoding="utf-8")
		except OSError:
			pass  # only the survival of a restart is lost


class DrainTracker:
	"""Time left until a slowly draining level (food, water) is empty, from its recent rate.

	update(level, now_s) with level 0..1 and a time in seconds; returns minutes left, or None while there is
	less than two minutes of history, the level isn't dropping, or it just went up (ate or drank: start over)."""
	WINDOW_S = 600
	MIN_SPAN_S = 120

	def __init__(self):
		self.samples = deque()

	def update(self, level, now_s):
		if level is None:
			self.samples.clear()
			return None
		if self.samples and level > self.samples[-1][1] + 0.001:
			self.samples.clear()
		self.samples.append((now_s, level))
		while self.samples and now_s - self.samples[0][0] > self.WINDOW_S:
			self.samples.popleft()
		start_s, start = self.samples[0]
		span = now_s - start_s
		if span < self.MIN_SPAN_S or start <= level:
			return None
		per_minute = (start - level) / span * 60
		return level / per_minute


def flight_info(frame):
	"""Speed, altitude, climb and heading while in a ship; None otherwise."""
	if not frame.HasField("vehicle") or not frame.vehicle.state.HasField("flight"):
		return None
	flight = frame.vehicle.state.flight
	instruments = flight.instruments
	settings = flight.settings
	def assist(field):
		availability = getattr(settings, field)
		if field == "ifcs_coupled":  # every ship has it; the game sends decoupled as enabled=False (checked live)
			return availability.enabled and availability.active
		return availability.active if availability.enabled else None
	return {
		"gear": DEPLOYMENT.get(flight.state.gear) if flight.state.HasField("gear") else None,
		"vtol": DEPLOYMENT.get(flight.state.vtol) if flight.state.HasField("vtol") else None,
		"landed": flight.state.is_landed,
		"assists": {key: assist(field) for key, field in ASSISTS.items()} if flight.HasField("settings") else {},
		"speed": instruments.speed,
		"altitude": optional(instruments, "altitude"),
		"radar_altitude": height_above_ground(instruments.radar_altitude),
		"climb": instruments.vertical_speed_indicator,
		"heading": instruments.heading,
		"g": instruments.g_meter.current if instruments.HasField("g_meter") else None,
		"g_peak": instruments.g_meter.max if instruments.HasField("g_meter") else None,
	}


def info_payload(frame):
	return {
		"ship": ship_info(frame),
		"quantum": quantum_info(frame),
		"you": you_info(frame),
		"flight": flight_info(frame),
		"contract": contract_info(frame),
		"weapons": weapons_info(frame),
		"performance": performance_info(frame),
	}
