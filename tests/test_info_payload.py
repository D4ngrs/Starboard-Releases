import pytest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

from sc.game.telemetry.v1 import api_pb2, types_pb2
from src.client import mock_frames
from src.game_log import Session
from src.info_payload import BalanceTracker, info_payload

A = types_pb2.VehicleAnnunciator


def vehicle_frame(**state):
	return api_pb2.TelemetryStreamResponse(vehicle=types_pb2.VehicleFrame(state=types_pb2.VehicleState(**state)))


def test_empty_frame_gives_all_none_and_never_raises():
	info = info_payload(api_pb2.TelemetryStreamResponse())
	assert info["ship"]["warnings"] == [] and info["ship"]["health"] is None
	assert info["quantum"] is None and info["contract"] is None and info["performance"] is None and info["weapons"] is None
	assert info["you"]["seat"] is None and info["you"]["location"] is None


def test_warnings_only_when_not_nominal():
	frame = vehicle_frame(annunciators=types_pb2.VehicleAnnunciator(
		pwr=A.ANNUNCIATOR_STATE_NOMINAL, thr=A.ANNUNCIATOR_STATE_MAJOR_FLASHING,
		prox=A.ANNUNCIATOR_STATE_MINOR_ON, cool=A.ANNUNCIATOR_STATE_OFF))
	assert info_payload(frame)["ship"]["warnings"] == [
		{"id": "thr", "label": "Thrusters", "level": "major", "flashing": True},
		{"id": "prox", "label": "Proximity", "level": "minor", "flashing": False},
	]


def test_quantum_whenever_the_ship_has_a_drive():
	assert info_payload(vehicle_frame())["quantum"] is None
	idle = vehicle_frame(quantum_travel=types_pb2.VehicleQuantumTravel(state=types_pb2.QUANTUM_TRAVEL_STATE_IDLE, spool_ratio=0.4))
	assert info_payload(idle)["quantum"] == {"state": "idle", "spool": pytest.approx(0.4), "calibration": 0.0, "destination": None,
		"eta_seconds": None, "remaining_m": None}
	travel = vehicle_frame(quantum_travel=types_pb2.VehicleQuantumTravel(
		state=types_pb2.QUANTUM_TRAVEL_STATE_TRAVELING,
		destination=types_pb2.LocationName(display_name="Hurston"), eta_seconds=42))
	quantum = info_payload(travel)["quantum"]
	assert quantum["state"] == "traveling" and quantum["destination"] == "Hurston" and quantum["eta_seconds"] == 42.0
	assert quantum["remaining_m"] is None


def test_location_and_contract():
	names = [types_pb2.LocationName(display_name=name) for name in ("Stanton", "Hurston", "Lorville")]
	frame = api_pb2.TelemetryStreamResponse(actor=types_pb2.ActorFrame(state=types_pb2.ActorState(
		location=types_pb2.ActorLocation(hierarchy=names, armistice_zone=True),
		tracked_contract=types_pb2.ActorContract(details=types_pb2.ContractDetails(
			title="Deliver cargo", objectives_completed=2, objectives_total=5)))))
	info = info_payload(frame)
	assert info["you"]["location"] == "Lorville" and info["you"]["location_parent"] == "Hurston"
	assert info["you"]["armistice"] is True
	assert info["contract"]["done"] == 2 and info["contract"]["total"] == 5 and info["contract"]["title"] == "Deliver cargo"


def test_pilot_seat_text():
	frame = api_pb2.TelemetryStreamResponse(actor=types_pb2.ActorFrame(state=types_pb2.ActorState(
		locomotion=types_pb2.ACTOR_LOCOMOTION_STATE_SEATED, crew_role=types_pb2.ACTOR_CREW_ROLE_PILOT)))
	assert info_payload(frame)["you"]["seat"] == "Pilot seat"


def test_mock_frame_fills_every_section():
	info = info_payload(next(mock_frames()))
	assert info["quantum"] and info["contract"] and info["performance"]
	assert info["you"]["location"] and info["ship"]["warnings"]


def test_vitals_environment_and_flight():
	frame = api_pb2.TelemetryStreamResponse(
		actor=types_pb2.ActorFrame(
			vitals=types_pb2.ActorVitals(heart_rate=72, gravity=0.98, pressure=101.3, intoxication_level=25),
			environment=types_pb2.ActorEnvironment(external_temperature=-12.5, ambient_radiation_rate=0.4, breathable_atmosphere=True)),
		vehicle=types_pb2.VehicleFrame(state=types_pb2.VehicleState(flight=types_pb2.VehicleFlight(
			instruments=types_pb2.VehicleFlightInstruments(speed=214, altitude=1240, radar_altitude=380, vertical_speed_indicator=12, heading=355)))))
	info = info_payload(frame)
	you = info["you"]
	assert (you["heart_rate"], you["gravity"], you["pressure"], you["intoxication"]) == (72, pytest.approx(0.98), pytest.approx(101.3), 25)
	assert (you["outside_temperature"], you["radiation"], you["breathable"]) == (-12.5, pytest.approx(0.4), True)
	flight = info["flight"]
	assert (flight["speed"], flight["altitude"], flight["radar_altitude"], flight["climb"], flight["heading"]) == (214, 1240, 380, 12, 355)


def test_flight_none_without_ship():
	assert info_payload(api_pb2.TelemetryStreamResponse())["flight"] is None


def test_all_warning_lights_with_their_state():
	frame = vehicle_frame(annunciators=types_pb2.VehicleAnnunciator(
		pwr=A.ANNUNCIATOR_STATE_NOMINAL, thr=A.ANNUNCIATOR_STATE_MAJOR_FLASHING, cool=A.ANNUNCIATOR_STATE_OFF,
		hit=A.ANNUNCIATOR_STATE_MINOR_ON))
	lights = {light["id"]: (light["state"], light["flashing"]) for light in info_payload(frame)["ship"]["lights"]}
	assert lights["pwr"] == ("nominal", False) and lights["thr"] == ("major", True)
	assert lights["cool"] == ("off", False) and lights["hit"] == ("minor", False)
	assert lights["misl"] == (None, False)  # not sent
	assert len(lights) == 10
	assert info_payload(vehicle_frame())["ship"]["lights"] == []


def test_boost_power_mode_type_and_peak_g():
	flight = types_pb2.VehicleFlight(instruments=types_pb2.VehicleFlightInstruments(
		boost=types_pb2.VehicleThrusterBoost(engaged=True, output=0.5, reserves=0.83, critical=False),
		g_meter=types_pb2.Gauge(current=2.0, max=8.06)))
	frame = vehicle_frame(name="RSI Galaxy", type=types_pb2.VEHICLE_TYPE_SPACESHIP, flight=flight,
		power=types_pb2.VehiclePowerState(engines=True, shield_generators=False, weapons=True),
		master_mode=types_pb2.VehicleMasterModeState(mode=types_pb2.VEHICLE_MASTER_MODE_NAVIGATION, spooled=False))
	info = info_payload(frame)
	ship = info["ship"]
	assert ship["boost"] == {"engaged": True, "output": 0.5, "reserves": pytest.approx(0.83), "critical": False}
	assert ship["power"]["engines"] is True and ship["power"]["shield_generators"] is False and len(ship["power"]) == 9
	assert ship["mode"] == {"mode": "nav", "spooled": False}
	assert ship["type"] == "spaceship"
	assert info["flight"]["g"] == 2.0 and info["flight"]["g_peak"] == pytest.approx(8.06)


def test_weapons_named_grouped_and_countermeasures():
	W = types_pb2.WeaponState
	weapons = [W(name=f"BEHR_LaserCannon_S5_99098868428{i}", is_powered=True, ready_to_fire=i != 0, contained_in_preset=True) for i in range(6)]
	weapons.append(W(name="KLWE_MassDriver_S2_123", is_powered=False, ready_to_fire=False, contained_in_preset=False))
	C = types_pb2.Countermeasures
	frame = api_pb2.TelemetryStreamResponse(weapons=types_pb2.WeaponsFrame(preset_name="", weapons=weapons, countermeasures=[
		C(type=C.COUNTERMEASURE_TYPE_DECOY, amount=25), C(type=C.COUNTERMEASURE_TYPE_NOISE, amount=10)]))
	info = info_payload(frame)["weapons"]
	assert info["group"] is None
	assert info["weapons"] == [
		{"name": "Behring Laser Cannon S5", "maker": "Behring", "type": "Laser Cannon", "size": 5,
			"count": 6, "ready": 5, "powered": 6, "in_group": 6},
		{"name": "Klaus & Werner Mass Driver S2", "maker": "Klaus & Werner", "type": "Mass Driver", "size": 2,
			"count": 1, "ready": 0, "powered": 0, "in_group": 0},
	]
	assert info["countermeasures"] == {"decoy": 25, "noise": 10}
	assert info_payload(api_pb2.TelemetryStreamResponse())["weapons"] is None


def test_performance_from_debug_info():
	debug = types_pb2.GameDebugInfo(fps=31.3, frame_time_ms=31.9, main_thread_ms=31.0, render_thread_ms=11.2, gpu_ms=11.9,
		vram=types_pb2.VideoMemory(used_mb=10954, budget_mb=15211),
		network=types_pb2.NetworkStats(ping_ms=25.4, packet_loss_percent=0, bits_per_second_in=1378845, bits_per_second_out=71058),
		server=types_pb2.ServerPerformance(fps=19.1, hitch_count=1), shard_id="pub_euw1b_13459838_030")
	frame = api_pb2.TelemetryStreamResponse(game=types_pb2.GameFrame(debug=debug))
	perf = info_payload(frame)["performance"]
	assert perf["fps"] == pytest.approx(31.3) and perf["gpu_ms"] == pytest.approx(11.9) and perf["vram_used_mb"] == 10954
	assert perf["ping_ms"] == pytest.approx(25.4) and perf["in_bps"] == 1378845 and perf["server_fps"] == pytest.approx(19.1)
	assert perf["hitches"] == 1 and perf["shard"] == "pub_euw1b_13459838_030"
	assert info_payload(api_pb2.TelemetryStreamResponse())["performance"] is None


def test_drain_tracker_estimates_time_left():
	from src.info_payload import DrainTracker
	tracker = DrainTracker()
	assert tracker.update(0.70, 0.0) is None  # no history yet
	assert tracker.update(0.6955, 60.0) is None  # under two minutes of history
	minutes = tracker.update(0.691, 120.0)  # 0.45 %/min
	assert minutes == pytest.approx(0.691 / 0.0045, rel=0.01)
	assert tracker.update(0.95, 130.0) is None  # ate: starts over
	assert tracker.update(None, 140.0) is None


def test_flight_states_gear_landed_and_assists():
	S = types_pb2
	on = S.Availability(enabled=True, active=True)
	off = S.Availability(enabled=True, active=False)
	flight = S.VehicleFlight(
		state=S.VehicleFlightState(is_landed=True, gear=S.VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTING),
		settings=S.VehicleFlightSettings(ifcs_coupled=off, ifcs_cruise_mode=on, ifcs_esp=on,
			ifcs_g_safe=S.Availability(enabled=False, active=False), ifcs_speed_limiter=on, ifcs_proximity_assist=off,
			ifcs_gravity_compensation=on))
	info = info_payload(vehicle_frame(flight=flight))["flight"]
	assert info["gear"] == "retracting" and info["landed"] is True and info["vtol"] is None
	assert info["assists"] == {"coupled": False, "cruise": True, "esp": True, "g_safe": None, "speed_limiter": True,
		"proximity_assist": False, "gravity_compensation": True}  # None: the ship doesn't have it


def test_decoupled_arrives_as_not_enabled():
	# Live (2026-12-20): the game sends decoupled as enabled=False, active=False. Every ship has coupled mode.
	S = types_pb2
	def coupled(enabled, active):
		flight = S.VehicleFlight(settings=S.VehicleFlightSettings(ifcs_coupled=S.Availability(enabled=enabled, active=active)))
		return info_payload(vehicle_frame(flight=flight))["flight"]["assists"]["coupled"]
	assert coupled(False, False) is False
	assert coupled(True, True) is True


def test_contract_tracker_keeps_details_between_revisions():
	# The game sends the details once per revision; later frames carry only the revision (checked live 2026-12-20).
	from src.info_payload import ContractTracker
	S = types_pb2
	def frame(revision=None, title=None):
		if revision is None:
			return api_pb2.TelemetryStreamResponse(actor=S.ActorFrame(state=S.ActorState()))
		contract = S.ActorContract(revision=revision)
		if title:
			contract.details.CopyFrom(S.ContractDetails(title=title, current_objective=S.ContractObjective(text="Go")))
		return api_pb2.TelemetryStreamResponse(actor=S.ActorFrame(state=S.ActorState(tracked_contract=contract)))
	tracker = ContractTracker()
	assert tracker.update(frame(1, "Bounty"))["title"] == "Bounty"
	assert tracker.update(frame(1))["title"] == "Bounty"  # details unset: keep the last received
	assert tracker.update(frame(2)) is None  # new revision, details not here yet
	assert tracker.update(frame(2, "Cargo"))["objective"] == "Go"
	assert tracker.update(frame()) is None  # no tracked contract
	assert tracker.update(frame(2)) is None  # forgotten after untracking


def test_contract_title_without_rep_brackets():
	from src.info_payload import contract_title
	raw = "Verified Bounty: Ernest Melcher | LRT (Solo Craft, Avg. Support)\u00a0 [50/100/175/400 Rep] [BP]*"
	assert contract_title(raw) == "Verified Bounty: Ernest Melcher | LRT (Solo Craft, Avg. Support)"
	assert contract_title("Deliver cargo") == "Deliver cargo"
	assert contract_title("") is None


def test_weapon_parts_of_odd_names():
	from src.info_payload import weapon_parts
	assert weapon_parts("XYZW_BallisticGatling_S3_42") == ("XYZW", "Ballistic Gatling", 3)  # unknown maker: code as-is
	assert weapon_parts("BEHR_LaserCannon_42") == ("Behring", "Laser Cannon", None)  # no size
	assert weapon_parts("") == (None, "Weapon", None)


def test_damage_tracker_counts_drops_not_drains():
	from src.info_payload import DamageTracker
	t = [0.0]
	tracker = DamageTracker(clock=lambda: t[0])
	ship = lambda faces, health=1.0, shld="nominal", name="Galaxy": {
		"name": name, "shield_faces": faces, "health": health, "lights": [{"id": "shld", "state": shld}]}
	assert tracker.update(ship([1, 1, 1, 1])) is None
	t[0] = 1.0
	assert tracker.update(ship([1, 1, 0.98, 1])) == {"age_ms": 0, "faces": [2], "hull": False}
	t[0] = 1.5
	assert tracker.update(ship([1, 1, 0.99, 1])) == {"age_ms": 500, "faces": [2], "hull": False}  # regen is no hit
	t[0] = 2.0
	assert tracker.update(ship([0.9, 0.9, 0.9, 0.9], shld="off"))["age_ms"] == 1000  # shields off: a drain
	t[0] = 3.0
	assert tracker.update(ship([0.9, 0.9, 0.9, 0.9], health=0.99, shld="off")) == {"age_ms": 0, "faces": [], "hull": True}
	t[0] = 3.5
	assert tracker.update(ship([0.8, 0.9, 0.9, 0.9], health=0.99, shld="nominal")) == {"age_ms": 0, "faces": [0], "hull": True}  # hull kept
	t[0] = 5.1
	assert tracker.update(ship([0.7, 0.9, 0.9, 0.9], health=0.99))["hull"] is False  # 2 s after the hull hit
	assert tracker.update(ship([1, 1], name="Cutter")) is None  # another ship starts over
	t[0] = 4.0
	assert tracker.update(ship([0.99, 0.99], name="Cutter")) is None  # even drain a frame before SHLD goes off
	assert tracker.update(ship([0.9, 0.99], name="Cutter"))["faces"] == [0]
	t[0] = 10.0
	tracker.update(ship([0.8, 0.99], name="Cutter"))
	t[0] = 11.0
	assert tracker.update(ship([0.8, 0.9], name="Cutter"))["faces"] == [0, 1]  # two sides within 2 s
	t[0] = 12.5
	assert tracker.update(ship([0.8, 0.9], name="Cutter"))["faces"] == [1]


def test_vitals_tracker_hits_bleeding_healing_downed_dead():
	from src.info_payload import VitalsTracker
	t = [0.0]
	v = VitalsTracker(clock=lambda: t[0])
	assert v.update(None) is None
	assert v.update(1.0)["hit_ms"] is None
	t[0] = 1.0
	s = v.update(0.8)
	assert s["hit_ms"] == 0 and s["hit_amount"] == 0.2 and not s["bleeding"]
	t[0] = 2.0
	s = v.update(0.7998)  # bleeding: a tiny drop
	assert s["bleeding"] and s["hit_ms"] == 1000
	t[0] = 3.5
	s = v.update(0.85)  # healing stops the bleeding mark
	assert s["healing"] and not s["bleeding"] and s["hit_ms"] is None
	assert v.update(0.0, ["GAME_EVENT_TYPE_ACTOR_DOWNED"]) == {"down": "downed"}
	assert v.update(0.0) == {"down": "downed"}
	assert v.update(0.12)["down"] is None  # revived
	assert v.update(0.0) == {"down": "downed"}  # no DOWNED event: still downed
	t[0] = 10.0
	assert v.update(0.0) == {"down": "dead"}  # frames stopped meanwhile: the stream restarted on death
	assert v.update(1.0)["down"] is None  # respawned
	assert v.update(0.0, ["GAME_EVENT_TYPE_ACTOR_DEAD"]) == {"down": "dead"}


def test_door_state():
	doors = types_pb2.VehicleDoorState
	assert info_payload(vehicle_frame())["ship"]["doors"] is None
	assert info_payload(vehicle_frame(doors=doors(open_state=doors.DOOR_OPEN_STATE_OPENED)))["ship"]["doors"] == "open"
	assert info_payload(vehicle_frame(doors=doors()))["ship"]["doors"] is None


def test_balance_change_of_the_session():
	tracker = BalanceTracker()
	assert tracker.update(0, "Ada", 1000) is None  # the game doesn't know the balance yet
	assert tracker.update(5000, "Ada", 1001) == 0
	assert tracker.update(17400, "Ada", 1100) == 12400
	assert tracker.update(4000, "Ada", 1200) == -1000
	assert tracker.update(0, "Ada", 1201) is None
	assert tracker.update(4500, "Ada", 1202) == -500
	assert tracker.update(4500, "Ada", 1202 + BalanceTracker.SESSION_GAP_S + 1) == 0  # a new session
	assert tracker.update(900, "Bob", 1203 + BalanceTracker.SESSION_GAP_S) == 0  # another player


def test_balance_session_survives_a_restart(tmp_path):
	path = tmp_path / "session.json"
	first = BalanceTracker()
	first.load(path)  # no file yet
	first.update(5000, "Ada", 1000)
	second = BalanceTracker()
	second.load(path)
	assert second.update(6000, "Ada", 1300) == 1000
	path.write_text("not json", encoding="utf-8")
	broken = BalanceTracker()
	broken.load(path)
	assert broken.update(6000, "Ada", 1400) == 0


def test_play_time_goes_on_after_a_restart(tmp_path):
	path = tmp_path / "session.json"
	first = BalanceTracker(path)
	assert first.minutes(1000) is None
	first.update(5000, "Ada", 1000)
	second = BalanceTracker()
	second.load(path)
	second.update(5000, "Ada", 1600)
	assert second.minutes(1600) == 10
	path.write_text('{"player": "Ada", "start": 5000, "seen": 1000}', encoding="utf-8")  # written by 0.3.1
	second.load(path)
	assert second.minutes(1060) == 1 and second.update(6000, "Ada", 1060) == 1000


def test_balance_follows_the_games_session(tmp_path):
	path = tmp_path / "session.json"
	evening = Session(1000, 0, 1000)
	first = BalanceTracker(path)
	assert first.update(5000, "Ada", 1100, evening) == 0
	assert first.update(5200, "Ada", 1110, evening) == 200  # a change is saved at once
	second = BalanceTracker()
	second.load(path)
	assert second.update(6000, "Ada", 20000, evening) == 1000  # Starboard was off for hours, the game wasn't
	third = BalanceTracker()
	third.load(path)
	# The next day: Starboard saw the game end, so the balance then is the one at the next start, however late it opens.
	assert third.update(9000, "Ada", 95000, Session(90000, 0, 90000, 20060)) == 3000
	third.load(path)
	assert third.update(9500, "Ada", 200000, Session(190000, 0, 190000, 150000)) == 0  # played without Starboard since
	third.load(path)
	assert third.update(9500, "Ada", 200000, Session(190000, 0, 190000)) == 0  # another version of the game
	path.write_text('{"player": "Ada", "start": 5000, "seen": 1500}', encoding="utf-8")  # written by 0.3.1
	third.load(path)
	assert third.update(5100, "Ada", 9000, evening) == 100


def test_balance_tracker_writes_at_most_once_a_minute(tmp_path):
	path = tmp_path / "session.json"
	tracker = BalanceTracker(path)
	tracker.update(5000, "Ada", 1000)
	path.unlink()
	tracker.update(5000, "Ada", 1030)
	assert not path.exists()
	tracker.update(5000, "Ada", 1061)
	assert path.exists()


def test_no_height_where_nothing_is_below():
	from src.info_payload import height_above_ground
	assert [height_above_ground(meters) for meters in (12.5, 0.0, 3.4028234663852886e38, float("inf"), float("nan"))] == [12.5, None, None, None, None]


def test_a_ground_vehicle_is_known_by_its_seat():
	from src.info_payload import seat_vehicle_type
	assert seat_vehicle_type("ANVL_Spartan_SCItem_Seat_Driver_1014937947637") == "ground"
	assert seat_vehicle_type("RSI_Ursa_Rover_Seat_Passenger_1") == "ground"
	assert [seat_vehicle_type(seat) for seat in ("", "RSI_Aurora_MR_Seat_Pilot_1", "ARGO_MOLE_Seat_Pilot_2")] == [None, None, None]
