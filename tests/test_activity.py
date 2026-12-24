"""The activity list: what the game's log tells, how it is counted, and that no player's name is kept."""
import time
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

import src.server as server
from src.activity import Activity, midnight
from src.demo import ROUND_S, demo_log
from src.game_log import LogEvents, contract_name, ship_name
from src.history import Recorder

T0 = datetime(2026, 12, 23, 12, tzinfo=timezone.utc).timestamp()
ME, OTHER = "204000000001", "204000000002"
MISSIONS = [f"{n:08x}-1111-4222-8333-444444444444" for n in range(9)]


def line(seconds, tag, text):
	stamp = datetime.fromtimestamp(T0 + seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
	return f"<{stamp}> [Notice] <{tag}> {text} [Team_X]\r\n"


def login(seconds=1):
	return line(seconds, "AccountLoginCharacterStatus_Character", f"Character: createdAt 1 - updatedAt 2 - geid {ME} - accountId 5 - name Me - state STATE_CURRENT")


def kill(seconds, vehicle, killer=ME, reason="Combat", ship="AEGS_Gladius_PU_AI_CRIM"):
	return line(seconds, "Vehicle Destroyed", f"Vehicle '{ship}_{vehicle}' [{vehicle}] class '{ship}' (owner player [0], driver [0]) destroyed: reason [{reason}] level [0] -> [2] flags [4066] killer 'Someone' [{killer}] authority [0]")


def accept(seconds, mission, title, contract="InterSec_Patrol_Nyx_Hard"):
	return line(seconds, "SHUDEvent_OnNotification", f'Added notification "Auftrag angenommen:  {title}: " [3] to queue. New queue size: 1, MissionId: [{mission}], ObjectiveId: []') \
		+ line(seconds, "CLocalMissionPhaseMarker::CreateMarker", f"Creating objective marker: missionId [{mission}], generator name [X], contract [{contract}], contractDefinitionId[{mission}]")


def ended(seconds, mission, state):
	return line(seconds, "MissionEnded", f"Received MissionEnded push message for: mission_id {mission} - mission_state MISSION_STATE_{state}")


def end(seconds, mission, how, player=ME):
	return line(seconds, "EndMission", f"Ending mission for player. MissionId[{mission}] Player[Me] PlayerId[{player}] CompletionType[{how}] Reason[Mission Ended]")


@pytest.fixture
def log(tmp_path):
	path = tmp_path / "Game.log"
	path.write_bytes(line(0, "Init", "Log started").encode())
	return path


def add(log, *lines):
	with open(log, "ab") as handle:
		handle.write("".join(lines).encode())


def read(reader, now=T0):
	reader.read(now)
	found = [(at - T0, kind, text) for at, kind, text in reader.found]
	reader.found.clear()
	return found


def test_own_kills_only_and_each_once(log):
	reader = LogEvents(lambda: [log], T0)
	add(log, login(), kill(5, 1), kill(6, 1), kill(7, 2, killer=OTHER), kill(8, 3, reason="Collision"), kill(9, 4, reason="SelfDestruct"), kill(10, 5, ship="VNCL_Glaive_PU_AI_VAN"))
	assert read(reader) == [(5, "kill", "Gladius"), (10, "kill", "Glaive")]
	assert read(reader) == []


def test_contracts_in_any_language_and_each_once(log):
	reader = LogEvents(lambda: [log], T0)
	done, failed, left, theirs, unknown, withdrawn = MISSIONS[:6]
	add(log, login(), accept(2, done, "Schwierige Patrouille <EM4>[100 Rep] [BP]*</EM4>"), accept(2, failed, "RSI: Order (M)"), accept(3, left, "Haul"), accept(3, theirs, "Theirs"))
	add(log, ended(10, done, "COMPLETED"), end(10, done, "Complete"), end(11, failed, "Fail"), ended(11, failed, "FAILED"), end(12, left, "Abandon"),
		end(13, theirs, "Complete", player=OTHER), ended(14, unknown, "COMPLETED"), ended(15, withdrawn, "WITHDRAWN"))
	assert read(reader) == [(10, "contract_done", "Schwierige Patrouille"), (11, "contract_failed", "RSI: Order (M)"), (12, "contract_left", "Haul"), (14, "contract_done", None)]


def test_a_bounty_never_names_its_target():
	note = "Contract Accepted:  Verified Bounty: Some Player | LRT: "
	for contract in ("BountyHuntersGuild_Bounty_Stanton_Easy_2", "InterSec_Bounty_Nyx_Hard", "BHG_Rockcracker_Zone1_EliminateSpecific", "Something_PvP_1"):
		assert contract_name(note, contract) == "Bounty"
	assert contract_name(note, None) is None  # nobody knows what kind it is
	assert contract_name("Contract Accepted:  Tracker License Certification: ", "BountyHuntersGuild_Certification_Medium_4") == "Tracker License Certification"


def test_names_of_ships():
	assert [ship_name(name) for name in ("AEGS_Vanguard_Sentinel_PU_AI_CRIM", "ANVL_Hornet_F7C", "VNCL_Stinger_AI_Super_Vandull", "CRUS_Starlifter_A2_Unmanned_Salvage", "Odd")] \
		== ["Vanguard Sentinel", "Hornet F7C", "Stinger", "Starlifter A2", "Odd"]


def test_special_characters_in_both_encodings(log):
	reader = LogEvents(lambda: [log], T0)
	add(log, login(), accept(2, MISSIONS[0], "Prüfung"), end(3, MISSIONS[0], "Complete"))
	with open(log, "ab") as handle:
		handle.write((accept(4, MISSIONS[1], "What’s Out There") + end(5, MISSIONS[1], "Complete")).encode("cp1252"))
	assert [text for _, _, text in read(reader)] == ["Prüfung", "What’s Out There"]


def test_half_a_line_waits_and_a_new_log_starts_over(log):
	reader = LogEvents(lambda: [log], T0)
	whole = kill(5, 1)
	add(log, login(), whole[:60])
	assert read(reader) == []
	add(log, whole[60:])
	assert read(reader) == [(5, "kill", "Gladius")]
	log.rename(log.with_name("old.log"))  # nothing holds it open
	log.write_bytes(line(100, "Init", "Log started").encode())
	add(log, kill(101, 7), login(102), kill(103, 1))
	assert read(reader) == [(103, "kill", "Gladius")]  # the one before the login could be anyone's


def test_long_logs_are_read_in_pieces(log, monkeypatch):
	monkeypatch.setattr(LogEvents, "CHUNK", 700)
	add(log, login(), *(kill(5 + n, n + 1) for n in range(20)), "x" * 2000 + "\n", kill(90, 99))
	assert len(read(LogEvents(lambda: [log], T0))) == 21


def test_the_past_is_not_reported_and_the_log_stays_untouched(log):
	add(log, login(), kill(5, 1), kill(50, 2))
	before = log.read_bytes(), log.stat().st_mtime_ns
	reader = LogEvents(lambda: [log], T0 + 20)
	found = []
	for _ in range(200):
		found += reader.take(T0 + 60)
		if found:
			break
		time.sleep(0.01)
	assert found == [(T0 + 50, "kill", "Gladius")]
	assert before == (log.read_bytes(), log.stat().st_mtime_ns)
	assert LogEvents(lambda: [], T0).read(T0) is None


def test_counts_by_period():
	now = midnight(T0) + 40000
	made = Activity()
	made.tick(now - 600, begin=now - 1000)
	for at, kind, value in ((now - 9 * 86400, "kill", None), (now - 2 * 86400, "kill", None), (now - 5000, "kill", None), (now - 900, "kill", None), (now - 100, "balance", 500),
		(now - 90, "balance", -200), (now - 80, "contract_failed", None), (now - 70, "take_off", None), (now - 950, "quantum", None)):
		made.add(at, kind, value)
	got = made.everything(now)
	assert [got["counts"][period]["kill"] for period in ("session", "today", "week")] == [1, 2, 3]
	session = got["counts"]["session"]
	assert (session["earned"], session["spent"], session["contract_failed"], session["quantum"]) == (500, 200, 1, 1)
	times = [event[0] for event in got["events"]]
	assert times == sorted(times, reverse=True) and len(times) == 7
	assert got["key"] == made.news(now) != made.news(now + 86400)


def test_a_session_without_a_log_ends_with_a_long_break():
	made = Activity()
	made.tick(T0)
	made.tick(T0 + 1700)
	assert made.began == T0
	made.tick(T0 + 1700 + 1900)
	assert made.began == T0 + 3600


def test_kept_over_a_restart_and_deleted_with_the_history(tmp_path):
	now = time.time()
	made = Recorder()
	made.open(tmp_path / "history.db", 200)
	made.happened([(now - 30, "kill", "Gladius"), (now - 20, "contract_done", "Patrol")])
	made.close()  # no frame came after them
	again = Recorder()
	again.open(tmp_path / "history.db", 200)
	again.remember(now)
	assert [event[1:] for event in again.activity.everything(now)["events"]] == [["contract_done", None, "Patrol"], ["kill", None, "Gladius"]]
	assert again.activity.everything(now)["counts"]["session"]["kill"] == 1
	again.clear()
	assert again.activity.everything(now)["events"] == [] and again.store.events() == []
	again.close()


def test_route_needs_the_token(monkeypatch):
	made = Recorder()
	made.activity.add(time.time(), "kill", None, "Gladius")
	monkeypatch.setattr(server, "recorder", made)
	c = TestClient(server.app, client=("127.0.0.1", 5000))
	monkeypatch.setattr(server, "lan_enabled", False)
	assert c.get("/api/activity").json()["counts"]["week"]["kill"] == 1
	monkeypatch.setattr(server, "lan_enabled", True)
	monkeypatch.setattr(server, "app_token", "right")
	assert c.get("/api/activity").status_code == 401


def test_the_demo_has_some_every_round():
	assert demo_log(0, 28) == []
	steps = [n * 0.05 for n in range(int(2 * ROUND_S / 0.05) + 1)]
	kinds = [kind for before, now in zip(steps, steps[1:]) for kind, _ in demo_log(before, now)]
	assert kinds == ["kill", "kill", "contract_done"] * 2
