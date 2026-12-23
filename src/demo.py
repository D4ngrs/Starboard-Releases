"""The demo: a made-up trip in place of the game's telemetry, so every view shows living panels without the game.

One round takes ROUND_S seconds: on foot, a fight in SCM, a quantum jump, then a landing with the gear forgotten at
first. Pure: a time in, a telemetry frame out. The server plays it (POST /api/demo) and stops it as soon as the real
game sends data."""
import math
import time

from sc.game.telemetry.v1 import types_pb2 as t
from src.client import mock_frames
from src.info_payload import BalanceTracker, ContractTracker, DamageTracker, DrainTracker, VitalsTracker

ROUND_S = 100
FOOT_END, FIGHT_END, QUANTUM_END = 16, 44, 70  # the last part, the landing, runs to ROUND_S
TOUCHDOWN = 92
START_BALANCE = 171_850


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
	frame.game.debug.shard_name = "Demo"
	actor, wave = frame.actor, math.sin
	state, vitals = actor.state, actor.vitals
	state.player_name = "Demo"
	state.uec_balance = START_BALANCE + (12_400 if seconds > 10 else 0)
	fight = FOOT_END <= now < FIGHT_END
	vitals.heart_rate = round((128 if fight else 84) + 6 * wave(seconds * 0.8))
	vitals.gravity, vitals.pressure = 1, 0.92
	vitals.body_temperature.current = 37 + 0.4 * wave(seconds * 0.1)
	vitals.hunger.current, vitals.thirst.current = max(30, 62 - seconds / 60), max(15, 35 - seconds / 40)
	vitals.health.current = 100 if now < 9 else ramp(now, 11, 15, 82, 100)
	actor.environment.external_temperature = 18 + 4 * wave(seconds * 0.05)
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
	return frame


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
			travel.eta_seconds, travel.remaining_distance_m = max(0, 66 - now), ramp(now, 54, 66, 4.2e9, 0)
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
