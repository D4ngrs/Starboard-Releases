"""The demo: a made-up trip in place of the game's telemetry, so every view shows living panels without the game.

One round takes ROUND_S seconds: on foot, for a while in hot air nobody can breathe, a fight in SCM, a quantum jump, then
a landing with the gear forgotten at first. Every tile has something to show in it (tests/js/demo.test.mjs): a new tile
needs its values here too. Pure: a time in, a telemetry frame out. The server plays it (POST /api/demo) and stops it as soon as the real
game sends data."""
import json
import math
import random
import time

from sc.game.telemetry.v1 import types_pb2 as t
from src.activity import midnight
from src.client import mock_frames
from src.info_payload import BalanceTracker, ContractTracker, DamageTracker, DrainTracker, VitalsTracker

ROUND_S = 100
FOOT_END, FIGHT_END, QUANTUM_END = 16, 44, 70  # the last part, the landing, runs to ROUND_S
TOUCHDOWN = 92
START_BALANCE = 171_850
FUEL_AT, FUEL_COST, PAID_AT, PAY = 7, 1_850, 95, 12_400  # each round: refuelled, and the contract done
OUTSIDE, OUTSIDE_END = 5, 14
CONTRACT = "Cargo to Orison"


class Trackers:
	"""Everything the payload remembers across frames. The demo has its own, so it never touches the player's."""

	def __init__(self):
		self.contract, self.balance = ContractTracker(), BalanceTracker()  # no file: the saved session stays as it is
		self.damage, self.vitals = DamageTracker(), VitalsTracker()
		self.drains = {"food": DrainTracker(), "water": DrainTracker()}

	def prime(self, now_s):
		"""Food and water a while ago, so their time left shows from the start."""
		self.drains["food"].update(0.66, now_s - 400)
		self.drains["water"].update(0.42, now_s - 400)


def ramp(now, start, end, first, last):
	"""From `first` at `start` to `last` at `end`, level outside."""
	share = max(0.0, min(1.0, (now - start) / (end - start)))
	return first + (last - first) * share


def height(now):
	"""Metres above the ground during the landing."""
	return ramp(now, QUANTUM_END, 80, 420, 90) if now < 80 else ramp(now, 80, TOUCHDOWN, 90, 0)


def demo_frame(seconds, sequence=1):
	"""The frame `seconds` after the demo began."""
	now = seconds % ROUND_S
	frame = next(mock_frames())
	frame.header.sequence = sequence
	frame.game.game_mode = "demo"
	actor, wave = frame.actor, math.sin
	_performance(frame.game.debug, 72 + 9 * wave(seconds * 0.7) + 4 * wave(seconds * 2.3), seconds)
	state, vitals = actor.state, actor.vitals
	state.player_name = "Demo"
	state.uec_balance = demo_balance(seconds)
	state.crime_stat = 1 if 33 <= now < 72 else 0  # for a kill in the fight; gone after the jump
	_contract(state.tracked_contract, seconds, now)
	fight = FOOT_END <= now < FIGHT_END
	vitals.heart_rate = round((128 if fight else 84) + 6 * wave(seconds * 0.8))
	vitals.gravity, vitals.pressure = 1, 0.92
	vitals.body_temperature.current = 37 + 0.4 * wave(seconds * 0.1)
	vitals.hunger.current, vitals.thirst.current = max(30, 62 - seconds / 60), max(15, 35 - seconds / 40)
	vitals.health.current = 100 if now < 9 else ramp(now, 11, 15, 82, 100)
	outside = OUTSIDE <= now < OUTSIDE_END
	actor.environment.external_temperature = 18 + 4 * wave(seconds * 0.05) if not outside else 58 + 3 * wave(seconds * 0.6)
	actor.environment.breathable_atmosphere = not outside
	actor.environment.ambient_radiation_rate = 0.4 if 8 <= now < 12 else 0
	vitals.oxygen.current = ramp(now, OUTSIDE, OUTSIDE_END, 100, 96) if outside else 100
	arrived = now >= QUANTUM_END - 2
	names = ("Stanton", "Crusader", "Orison") if arrived else ("Stanton", "Hurston", "Lorville")
	del state.location.hierarchy[:]
	state.location.hierarchy.extend([t.LocationName(display_name=name) for name in names])
	state.location.jurisdiction.display_name = "Crusader Industries" if arrived else "Hurston Dynamics"
	state.location.armistice_zone = now < 5 or now >= 78
	if now < FOOT_END:
		state.locomotion = t.ACTOR_LOCOMOTION_STATE_ON_FOOT
		state.crew_role = t.ACTOR_CREW_ROLE_NONE if hasattr(t, "ACTOR_CREW_ROLE_NONE") else 0
		frame.ClearField("vehicle")
		frame.ClearField("weapons")
		return frame
	_ship(frame.vehicle.state, seconds, now)
	_weapons(frame.weapons, seconds, now)
	return frame


def demo_balance(seconds):
	"""The aUEC balance: refuelled in every round, and paid for its contract."""
	def times(at):
		return int((seconds - at) // ROUND_S) + 1
	return START_BALANCE - FUEL_COST * times(FUEL_AT) + PAY * times(PAID_AT)


def _contract(tracked, seconds, now):
	step = 0 if now < 10 else 1 if now < TOUCHDOWN else 2 if now < PAID_AT else 3
	details = tracked.details
	tracked.revision = int(seconds // ROUND_S) * 4 + step + 1
	details.title, details.giver_name = CONTRACT, "Covalex"
	details.current_objective.text = ("Pick up 4 boxes at Lorville", "Fly to Orison", "Hand over 4 boxes at Orison", "Hand over 4 boxes at Orison")[step]
	details.objectives_completed, details.objectives_total = step, 3
	details.ends_at_unix_ms = int((time.time() + 3600 - now) * 1000)  # the same moment for the whole round


def _weapons(weapons, seconds, now):
	fight = now < FIGHT_END
	weapons.preset_name = "All guns"
	del weapons.weapons[:]
	for i, name in enumerate(("BEHR_LaserCannon_S3_1", "BEHR_LaserCannon_S3_2", "KLWE_LaserRepeater_S2_3", "KLWE_LaserRepeater_S2_4")):
		firing = 20 <= now < 40 and math.sin(seconds * 2.5 + i) > 0.3
		weapons.weapons.add(name=name, is_powered=fight, ready_to_fire=fight and not firing, contained_in_preset=True)
	del weapons.countermeasures[:]
	kinds = t.Countermeasures
	weapons.countermeasures.add(type=kinds.COUNTERMEASURE_TYPE_DECOY, amount=12 - 4 * (now >= 26) - 5 * (now >= 28))
	weapons.countermeasures.add(type=kinds.COUNTERMEASURE_TYPE_NOISE, amount=8 - 2 * (now >= 27))


def _performance(debug, fps, seconds):
	debug.shard_name = "Demo"
	debug.fps, debug.frame_time_ms = fps, 1000 / fps
	debug.main_thread_ms, debug.render_thread_ms, debug.gpu_ms = 820 / fps, 640 / fps, 930 / fps
	debug.vram.used_mb, debug.vram.budget_mb = round(9_400 + 300 * math.sin(seconds * 0.1)), 15_200
	debug.network.bits_per_second_in = round(310_000 + 60_000 * math.sin(seconds * 0.9))
	debug.network.bits_per_second_out = round(74_000 + 15_000 * math.sin(seconds * 1.1))
	lag = 58 <= seconds % ROUND_S < 64  # a moment of bad connection
	debug.network.ping_ms = round((130 if lag else 38) + 5 * math.sin(seconds * 0.8))
	debug.network.packet_loss_percent = 2.4 if lag else 0.2
	debug.server.fps, debug.server.max_frame_time_ms = 27 + 2 * math.sin(seconds * 0.4) - 12 * lag, 48 + 90 * lag
	debug.server.hitch_count = int((seconds + ROUND_S - 58) // ROUND_S)


def _ship(ship, seconds, now):
	wave, light = math.sin, t.VehicleAnnunciator
	fight, jump = now < FIGHT_END, FIGHT_END <= now < QUANTUM_END
	ship.name, ship.type = "Demo Ship", t.VEHICLE_TYPE_SPACESHIP
	ship.master_mode.mode = t.VEHICLE_MASTER_MODE_NAVIGATION if jump else t.VEHICLE_MASTER_MODE_SCM
	ship.master_mode.spooled = True
	ship.doors.open_state = t.VehicleDoorState.DOOR_OPEN_STATE_OPENED if now > 95 else t.VehicleDoorState.DOOR_OPEN_STATE_CLOSED
	ship.health = 0.93 if now < 31 else 0.81
	# Two hits on the front, one on the left; the shields recover afterwards
	front = 1.0 if now < 24 else 0.62 if now < 29 else ramp(now, 34, FIGHT_END, 0.18, 1)
	left = 1.0 if now < 32 else ramp(now, 36, FIGHT_END, 0.55, 1)
	del ship.shields.faces[:]
	ship.shields.faces.extend([front, 1.0, left, 1.0])
	ship.shields.level = (front + left + 2) / 4
	for name in ("pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr"):
		setattr(ship.annunciators, name, light.ANNUNCIATOR_STATE_NOMINAL)
	if 24 <= now < 38:
		ship.annunciators.hit = light.ANNUNCIATOR_STATE_MAJOR_FLASHING
	if 26 <= now < 30:
		ship.annunciators.misl = light.ANNUNCIATOR_STATE_MAJOR_FLASHING

	if 36 <= now < 43:
		ship.annunciators.cool = light.ANNUNCIATOR_STATE_MINOR_ON  # hot from the fight
	if 84 <= now < TOUCHDOWN:
		ship.annunciators.prox = light.ANNUNCIATOR_STATE_MINOR_ON
	for system in ship.power.DESCRIPTOR.fields:
		setattr(ship.power, system.name, True)
	loose = 36 <= now < 42  # decoupled, without the G limit
	for name, active in (("coupled", not loose), ("g_safe", not loose), ("esp", fight), ("cruise_mode", 66 <= now < 76),
			("speed_limiter", now >= 76), ("proximity_assist", now >= 78), ("gravity_compensation", True)):
		assist = getattr(ship.flight.settings, f"ifcs_{name}")
		assist.enabled, assist.active = True, active

	dials, flying = ship.flight.instruments, ship.flight.state
	dials.hydrogen_fuel = ramp(now, FOOT_END, ROUND_S, 0.82, 0.55)
	dials.quantum_fuel = ramp(now, 54, 66, 0.9, 0.6)
	dials.g_meter.current, dials.g_meter.max = 1, 1
	dials.boost.reserves = 1
	flying.gear = t.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED
	flying.is_landed = False
	flying.vtol = t.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED if now >= 78 else t.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED
	travel = ship.quantum_travel
	travel.Clear()
	travel.state = t.QUANTUM_TRAVEL_STATE_IDLE
	if fight:
		turn = seconds * 0.9
		dials.speed = 190 + 70 * wave(turn)
		dials.g_meter.current, dials.g_meter.max = max(0.3, 4.6 + 3.8 * wave(turn)), 8.4
		dials.heading = (120 + 70 * wave(seconds * 0.35)) % 360
		dials.altitude = dials.radar_altitude = 2400 + 500 * wave(seconds * 0.3)
		dials.vertical_speed_indicator = 150 * math.cos(seconds * 0.3)
		dials.boost.reserves = 0.55 + 0.4 * wave(seconds * 0.5)
		dials.boost.engaged = math.cos(seconds * 0.5) < 0
	elif jump:
		dials.heading, dials.speed = 214, 40
		dials.altitude = 120_000
		travel.destination.display_name = "Orison"
		travel.state = t.QUANTUM_TRAVEL_STATE_ALIGNING
		travel.spool_ratio, travel.calibration_ratio = ramp(now, 45, 50, 0, 1), ramp(now, 50, 54, 0, 1)
		if now >= 54:
			travel.state = t.QUANTUM_TRAVEL_STATE_TRAVELING
			travel.eta_seconds, travel.remaining_distance_m = max(0, 66 - now), ramp(now, 54, 66, 31.9e9, 0)
			dials.speed = 180_000
		if now >= 66:
			travel.state = t.QUANTUM_TRAVEL_STATE_COOLDOWN
			dials.speed = 300
	else:
		ground = height(now)
		dials.heading, dials.speed = 214, 0 if now >= TOUCHDOWN else ramp(now, QUANTUM_END, 84, 90, 9)
		dials.radar_altitude, dials.altitude = ground, ground + 60
		dials.vertical_speed_indicator = (height(now + 0.1) - ground) / 0.1
		flying.is_landed = now >= TOUCHDOWN
		if now >= 85:
			flying.gear = t.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYING if now < 87 else t.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED


SCANS = (  # signature, then one of its rocks up close
	(10800, {"name": "Bexalite", "mass": 8120, "resistance": 24, "instability": 31.46}),
	(6340, {"name": "Quantainium", "mass": 3475, "resistance": 61, "instability": 412.08}),
	(12000, {"name": "Hephaestanite", "mass": 455, "resistance": 0, "instability": 37.42}),  # more than one thing fits
	(17080, {"name": "Iron", "mass": 27519, "resistance": 12, "instability": 5.2}),
)
SCAN_S = 20  # per scan; the last seconds without one, so the panel fades


def demo_scan(seconds):
	"""(signature, rock) at any time in the demo, or (None, None) between two scans."""
	return SCANS[int(seconds // SCAN_S) % len(SCANS)] if seconds % SCAN_S < SCAN_S - 3 else (None, None)


def demo_afk(seconds):
	"""An AFK countdown for the demo: it runs out once a round."""
	left = ROUND_S - seconds % ROUND_S
	return {"idle_seconds": 900 - left, "warning_seconds": 15, "warning_active": True, "kicking_seconds_remaining": left, "in_menu": False}


# Its History page: play sessions of the last weeks, (days ago, hour it began, minutes, ships).
SESSIONS = ((0, None, 161, ("Gladius",)), (1, 20.25, 185, ("Cutlass Black",)), (3, 18.5, 72, ("Galaxy",)), (4, 14.03, 260, ("Gladius", "Cutlass Black", "Prospector")),
	(6, 21, 95, ("Gladius",)), (9, 19.6, 140, ("Prospector",)), (11, 16.4, 205, ("Galaxy", "Gladius")), (17, 20, 118, ("Cutlass Black",)), (24, 13.2, 230, ("Galaxy",)))


BLUEPRINTS = {"Arclight Pistol": ("Pistol", None, None, "Laser"), "Venture Core": ("Light Armor", None, None, None), "FR-66": ("Shield Generator", 1, "A", "Military"),
	"Attrition-1 Repeater": ("Laser Repeater", 1, None, None), "ParaMed Refill": ("MedGel Refill", None, None, None), "Monde Arms": ("Heavy Armor", None, None, None),
	"NDB-30 Repeater": ("Neutron Repeater", 3, None, None), "S71 Rifle Magazine": ("Magazine", None, None, None), "S71 Rifle": ("Assault Rifle", None, None, "Ballistic"),
	"Testudo Core": ("Medium Armor", None, None, None), "JS-300": ("Power Plant", 1, "A", "Military")}


def demo_blueprints(store):
	"""The History page's list: those of the demo's sessions, newest first."""
	return [{"name": event["text"], "t": event["t"], "contract": event["data"]["contract"], **dict(zip(("type", "size", "grade", "class"), BLUEPRINTS[event["text"]]))} for event in reversed(store.events()) if event["kind"] == "blueprint"]


def demo_history(store, now):
	"""Fill an empty history.Store: the same sessions every time, counted back from now."""
	chance, balance, prints = random.Random(7), 1_240_000, iter(BLUEPRINTS)
	for days, hour, minutes, ships in reversed(SESSIONS):
		began = now - 60 - minutes * 60 if hour is None else midnight(now, days) + hour * 3600
		samples, events = [], []

		def add(at, kind, value=None, text=None, data=None):
			events.append((int(at * 1000), kind, value, text, json.dumps(data) if data else None))

		flights = max(2, minutes // 40)
		length = minutes * 60 / flights
		for flight in range(flights):
			ship, start = ships[flight * len(ships) // flights], began + flight * length + 120
			flown = length - 420  # then on foot: a gap in the graph
			place = chance.choice(("Orison", "Everus Harbor", "Lorville", "Port Tressler", "Area18", "Baijini Point"))
			top = chance.uniform(180, 420)
			add(start, "ship", text=ship)
			add(start + 90, "take_off", text=ship)
			add(start + flown * 0.3, "quantum", text=place)
			add(start + flown * 0.45, "quantum_end", text=place)
			for _ in range(chance.randint(0, 3) if ship != "Prospector" else 0):
				add(start + flown * chance.uniform(0.5, 0.75), "kill", text=chance.choice(("Gladius", "Cutlass Black", "Arrow", "Buccaneer", "Avenger Titan")))
			if chance.random() < 0.3:
				add(start + flown * 0.6, "wreck", text=chance.choice(("Hornet F7A Mk1", "Freelancer")), data={"how": chance.choice(("player", "npc", "crash"))})
			if chance.random() < 0.7:
				kind, title, at = "contract_done" if chance.random() < 0.85 else "contract_failed", chance.choice(("Patrol Dangerous Sector", "Small Cargo Haul", "Bounty", "Recover Lost Cargo")), start + flown * 0.78
				add(at, kind, text=title)
				if kind == "contract_done" and title != "Small Cargo Haul" and (name := next(prints, None)):
					add(at + 0.5, "blueprint", text=name, data={"contract": title, "ended": at})
			change = chance.choice((45000, 32500, 18000, 12000, 7800, -11100, -28400))
			balance += change
			add(start + flown * 0.8, "balance", change, data={"balance": balance})
			if days == 0 and flight == flights - 1:  # the newest ends with a lost ship: the tour's step about them shows it
				add(start + flown * 0.88, "wreck", text="Cutlass Black", data={"how": "npc"})
				add(start + flown * 0.95, "ship_lost", text=ship, data={"how": "npc"})
			else:
				add(start + flown * 0.95, "landed", text=ship)
				add(start + flown, "ship_left", text=ship)
			for second in range(0, int(flown), 5):
				way = second / flown
				rise = max(0.0, min(1.0, (way - 0.04) * 9, (0.95 - way) * 9))
				turn = math.sin(second / 47 + top) * math.sin(second / 13)
				samples.append((int((start + second) * 1000), rise * top * (0.8 + 0.2 * turn), rise * 42000 * (0.9 + 0.1 * math.sin(second / 300)), None, 0.0, 90.0, 1 + rise * 3.2 * abs(turn)))
		store.write(samples, sorted(events, key=lambda event: event[0]), int(began * 1000), int((began + minutes * 60) * 1000), began)


LOG = ((29, "kill", "Gladius"), (41, "kill", "Cutlass Black"), (PAID_AT, "contract_done", CONTRACT))


def demo_log(before, seconds):
	"""What the game's log would tell between two moments of the demo: (kind, text)."""
	return [(kind, text) for at, kind, text in LOG if (before - at) // ROUND_S != (seconds - at) // ROUND_S]
