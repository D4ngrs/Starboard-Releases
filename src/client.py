import json
import sys
import time
from pathlib import Path

import grpc


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from src import app_paths  # noqa: E402
GEN = app_paths.resource_dir() / "gen"
sys.path.insert(0, str(GEN))

from sc.game.telemetry.v1 import api_pb2, api_pb2_grpc, types_pb2


ADDRESS = "127.0.0.1:2942"


def load_passphrase():
	import os

	import src.config_store as config_store

	passphrase = os.environ.get("SC_PASSPHRASE", "").strip()
	if passphrase:
		return passphrase
	return str(config_store.load_config().get("passphrase", "")).strip() or None


def mock_frames():
	sequence = 1
	while True:
		frame = api_pb2.TelemetryStreamResponse(
			header=types_pb2.FrameHeader(sequence=sequence),
			game=types_pb2.GameFrame(
				state=types_pb2.GAME_STATE_IN_GAME,
				game_mode="mock",
				debug=types_pb2.GameDebugInfo(
					network=types_pb2.NetworkStats(ping_ms=38, packet_loss_percent=0.2),
					server=types_pb2.ServerPerformance(fps=24),
					shard_name="Mock shard",
				),
			),
			actor=types_pb2.ActorFrame(
				vitals=types_pb2.ActorVitals(
					health=types_pb2.Gauge(current=88, max=100),
					oxygen=types_pb2.Gauge(current=100, max=100),
					hunger=types_pb2.Gauge(current=62, max=100),
					thirst=types_pb2.Gauge(current=35, max=100),
					body_temperature=types_pb2.Gauge(current=37, max=45),
				),
				state=types_pb2.ActorState(
					locomotion=types_pb2.ACTOR_LOCOMOTION_STATE_SEATED,
					crew_role=types_pb2.ACTOR_CREW_ROLE_PILOT,
					uec_balance=1284500,
					location=types_pb2.ActorLocation(
						hierarchy=[types_pb2.LocationName(display_name=name) for name in ("Stanton", "Hurston", "Lorville")],
						jurisdiction=types_pb2.LocationName(display_name="Hurston Dynamics"),
					),
					tracked_contract=types_pb2.ActorContract(details=types_pb2.ContractDetails(
						title="Deliver cargo to Everus Harbor", giver_name="Covalex",
						current_objective=types_pb2.ContractObjective(text="Pick up 4 boxes at Lorville"),
						objectives_completed=1, objectives_total=3,
						ends_at_unix_ms=int(time.time() * 1000) + 3_600_000,
					)),
				),
				environment=types_pb2.ActorEnvironment(breathable_atmosphere=True),
			),
			vehicle=types_pb2.VehicleFrame(
				state=types_pb2.VehicleState(
					name="Mock Ship",
					manufacturer="Roberts Space Industries",
					health=0.93,
					lights_enabled=True,
					annunciators=types_pb2.VehicleAnnunciator(
						pwr=types_pb2.VehicleAnnunciator.ANNUNCIATOR_STATE_NOMINAL,
						cool=types_pb2.VehicleAnnunciator.ANNUNCIATOR_STATE_MINOR_ON,
					),
					quantum_travel=types_pb2.VehicleQuantumTravel(
						state=types_pb2.QUANTUM_TRAVEL_STATE_TRAVELING,
						destination=types_pb2.LocationName(display_name="Everus Harbor"),
						eta_seconds=max(0, 95 - sequence // 20),
						remaining_distance_m=4.2e9,
					),
					flight=types_pb2.VehicleFlight(
						state=types_pb2.VehicleFlightState(
							gear=types_pb2.VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED,
						),
						instruments=types_pb2.VehicleFlightInstruments(
							hydrogen_fuel=0.75,
							quantum_fuel=0.6,
							boost=types_pb2.VehicleThrusterBoost(reserves=0.8),
						),
					),
					power=types_pb2.VehiclePowerState(
						engines=True,
						shield_generators=True,
					),
					shields=types_pb2.VehicleShields(
						level=1.0,
						faces=[1.0, 0.9, 0.95, 1.0],
					),
				),
			),
				weapons=types_pb2.WeaponsFrame(
					preset_name="Mock Weapons",
					weapons=[
						types_pb2.WeaponState(name="Mock Cannon", ready_to_fire=True),
						types_pb2.WeaponState(name="Mock Cannon 2", ready_to_fire=True),
					],
					countermeasures=[
						types_pb2.Countermeasures(
							type=types_pb2.Countermeasures.COUNTERMEASURE_TYPE_DECOY,
							amount=12,
						),
						types_pb2.Countermeasures(
							type=types_pb2.Countermeasures.COUNTERMEASURE_TYPE_NOISE,
							amount=8,
						),
					],
				),
		)
		yield frame
		sequence += 1
		time.sleep(0.05)


def telemetry_frames(passphrase, refused=None):
	"""The game's frames, for as long as it takes. `refused()` is called when the passphrase is wrong, which ends it."""
	while True:
		channel = grpc.insecure_channel(ADDRESS)
		stub = api_pb2_grpc.GameTelemetryServiceStub(channel)
		metadata = (("authorization", f"Bearer {passphrase}"),)
		try:
			request = api_pb2.TelemetryStreamRequest()
			for frame in stub.TelemetryStream(request, metadata=metadata):
				yield frame
		except grpc.RpcError as error:
			code = error.code()
			if code == grpc.StatusCode.UNAUTHENTICATED:
				print("UNAUTHENTICATED: wrong or regenerated passphrase; set the new SC_PASSPHRASE")
				if refused:
					refused()
				return
			if code == grpc.StatusCode.RESOURCE_EXHAUSTED:
				print("RESOURCE_EXHAUSTED: waiting 1 s before retry")
				time.sleep(1)
			elif code == grpc.StatusCode.UNAVAILABLE:
				print("UNAVAILABLE: game not running or telemetry off; retrying in 3 s")
				time.sleep(3)
			else:
				print(f"{code.name if code else 'UNKNOWN'}: {error.details()}")
				time.sleep(3)
		finally:
			channel.close()


def list_triggerable_actions(passphrase):
	channel = grpc.insecure_channel(ADDRESS)
	stub = api_pb2_grpc.GameTelemetryServiceStub(channel)
	metadata = (("authorization", f"Bearer {passphrase}"),)
	try:
		response = stub.ListTriggerableActions(
			api_pb2.ListTriggerableActionsRequest(),
			metadata=metadata,
			timeout=5,
		)
		return [
			{
				"action_name": action.action_name,
				"category": action.category,
				"holdable": action.holdable,
			}
			for action in response.actions
		]
	except grpc.RpcError as error:
		raise error
	finally:
		channel.close()


def trigger_game_action(passphrase, action_name, hold_ms=0):
	channel = grpc.insecure_channel(ADDRESS)
	stub = api_pb2_grpc.GameTelemetryServiceStub(channel)
	metadata = (("authorization", f"Bearer {passphrase}"),)
	request = api_pb2.TriggerGameActionRequest(action_name=action_name)
	if hold_ms:
		request.hold_ms = hold_ms
	try:
		response = stub.TriggerGameAction(
			request,
			metadata=metadata,
			timeout=5,
		)
		status_name = api_pb2.TriggerGameActionStatus.Name(response.status)
		return {
			"status": status_name,
			"message": response.message,
		}
	except grpc.RpcError as error:
		raise error
	finally:
		channel.close()
