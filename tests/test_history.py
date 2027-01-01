"""The history: what is recorded from the telemetry, how it is stored, limited and deleted."""
import asyncio
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

import pytest
from fastapi.testclient import TestClient

import src.config_store as config_store
import src.server as server
from src.game_log import Session
from src.history import Recorder, Store

T0 = 1_800_000_000.0


def payload(ship="Gladius", uec=1000, down=None, landed=False, quantum="idle", destination=None, game="GAME_STATE_IN_GAME", **flight):
	values = {"speed": 100.0, "altitude": 5000.0, "radar_altitude": 300.0, "climb": 1.0, "heading": 90.0, "g": 1.0, "landed": landed, **flight}
	return {"game": game, "frozen": False, "vehicle": bool(ship), "vehicle_name": ship or "", "info": {
		"you": {"uec": uec, "state": {"down": down}}, "flight": values if ship else None,
		"quantum": {"state": quantum, "destination": destination} if ship else None}}


@pytest.fixture
def recorder(tmp_path):
	made = Recorder()
	made.open(tmp_path / "history.db", 200)
	yield made
	made.close()


def play(recorder, steps, step_s=1.0, start=T0, player="Me", game=None):
	"""One payload every step_s seconds; returns the time after the last."""
	now = start
	for one in steps:
		recorder.frame(one, now, player, game)
		now += step_s
	recorder.flush()
	return now


def kinds(recorder):
	return [event["kind"] for event in recorder.store.events()]


def test_flight_values_four_times_a_second(recorder):
	play(recorder, [payload(speed=float(i)) for i in range(200)], step_s=0.05)
	samples = recorder.store.samples(T0, T0 + 60)
	assert 38 <= len(samples) <= 41
	assert samples[0] == {"t": T0, "speed": 0.0, "altitude": 5000.0, "ground": 300.0, "climb": 1.0, "heading": 90.0, "g": 1.0}
	assert len(recorder.store.samples(T0 + 5, T0 + 6)) in (4, 5)


def test_nothing_on_foot_in_the_menu_or_while_frozen(recorder):
	play(recorder, [payload(ship=None), payload(game="GAME_STATE_MAIN_MENU"), {**payload(), "frozen": True}])
	assert recorder.store.samples() == []


def test_switched_off_records_nothing(recorder):
	recorder.on = False
	play(recorder, [payload(), payload(uec=2000)])
	assert recorder.store.summary()["sessions"] == 0


def test_the_graphs_remember_the_last_half_hour_also_switched_off(recorder):
	recorder.on = False
	first = recorder.recent.news()
	assert (first["n"], first["sample"]) == (0, None)
	play(recorder, [payload(landed=True)] * 3 + [payload(speed=1234.567, altitude=None)] * 1900)
	news, everything = recorder.recent.news(), recorder.recent.everything()
	assert news["n"] == 1903 and len(everything["samples"]) == 1801 and news["key"] == everything["key"] == first["key"]
	assert news["sample"] == everything["samples"][-1] == [T0 + 1902, 1234.57, None, 300.0, 1.0, 1.0]
	assert news["events_n"] == 1 and news["event"] is None  # the take-off is longer ago than that
	assert recorder.samples == recorder.events == [] and recorder.store.samples() == []


def test_the_graphs_go_on_after_a_restart(tmp_path):
	recorder = Recorder()
	recorder.open(tmp_path / "history.db", 200)
	play(recorder, [payload(landed=True)] * 3 + [payload(speed=50.0)] * 5)
	recorder.close()
	recorder = Recorder()
	recorder.open(tmp_path / "history.db", 200)
	recorder.remember(T0 + 1804)
	assert [s[0] for s in recorder.recent.everything()["samples"]] == [T0 + 4, T0 + 5, T0 + 6, T0 + 7]
	recorder.remember(T0 + 1804)
	recorder.clear()
	assert recorder.recent.everything()["samples"] == []
	recorder.close()


def test_a_clock_set_back_starts_the_graphs_over(recorder):
	play(recorder, [payload()] * 5)
	key = recorder.recent.key
	play(recorder, [payload()] * 2, start=T0 - 3600)
	assert recorder.recent.key != key and len(recorder.recent.samples) == 2


def test_balance_changes_only(recorder):
	play(recorder, [payload(uec=u) for u in (0, 1000, 1000, 0, 1500, 1200)])
	assert [(e["value"], e["data"]["balance"]) for e in recorder.store.events() if e["kind"] == "balance"] == [(500, 1500), (-300, 1200)]


def test_another_player_is_no_balance_change_and_no_name_is_stored(recorder, tmp_path):
	after = play(recorder, [payload(uec=1000)], player="SecretName")
	play(recorder, [payload(uec=9000)], start=after, player="OtherName")
	assert kinds(recorder) == []
	recorder.close()
	stored = b"".join(path.read_bytes() for path in tmp_path.glob("history.db*"))
	assert b"SecretName" not in stored and b"OtherName" not in stored


def test_ship_changes_once_they_last(recorder):
	on_foot, gladius = payload(ship=None), payload()
	play(recorder, [on_foot, gladius, gladius, gladius, on_foot, gladius, gladius, gladius, on_foot, on_foot, on_foot, on_foot])
	events = recorder.store.events()
	assert [(e["kind"], e["text"], e["t"]) for e in events] == [("ship", "Gladius", T0 + 1), ("ship_left", "Gladius", T0 + 8)]


def test_take_off_landing_and_the_first_state_is_no_news(recorder):
	play(recorder, [payload(landed=True)] * 3 + [payload()] * 3 + [payload(landed=True)] * 3)
	assert [(e["kind"], e["t"]) for e in recorder.store.events()] == [("take_off", T0 + 3), ("landed", T0 + 6)]


def test_quantum_travel_keeps_the_destination(recorder):
	play(recorder, [payload(quantum="aligning", destination="Daymar"), payload(quantum="traveling"), payload(quantum="traveling"), payload(quantum="cooldown")])
	assert [(e["kind"], e["text"], e["t"]) for e in recorder.store.events()] == [("quantum", "Daymar", T0 + 1), ("quantum_end", "Daymar", T0 + 3)]


def test_downed_and_dead(recorder):
	play(recorder, [payload(), payload(down="downed"), payload(down="downed"), payload(down="dead"), payload()])
	assert kinds(recorder) == ["downed", "dead"]


def test_sessions_follow_the_games(recorder):
	first, second = Session(T0, 0, T0), Session(T0 + 9000, 0, T0 + 9000)
	play(recorder, [payload()], game=first)
	play(recorder, [payload()], start=T0 + 8000, game=first)  # a long break of Starboard, the same game
	play(recorder, [payload()], start=T0 + 9100, game=second)
	assert [(s["began"], s["ended"]) for s in recorder.store.sessions()] == [(T0 + 9100, T0 + 9100), (T0, T0 + 8000)]


def test_sessions_without_a_log_end_after_a_break(recorder):
	for start in (T0, T0 + 1000, T0 + 5000):
		play(recorder, [payload()], start=start)
	assert len(recorder.store.sessions()) == 2


def test_the_batchs_last_word_on_the_game_counts(recorder):
	old, new = Session(T0, 0, T0), Session(T0 + 9000, 0, T0 + 9000)
	play(recorder, [payload()], game=old)
	recorder.frame(payload(), T0 + 9100, "Me", old)  # the log is looked at a moment after the first frame
	recorder.frame(payload(), T0 + 9101, "Me", new)
	recorder.flush()
	assert len(recorder.store.sessions()) == 2


def test_a_log_that_is_gone_ends_the_session_by_time(recorder):
	play(recorder, [payload()], game=Session(T0, 0, T0))
	play(recorder, [payload()], start=T0 + 9000)
	assert len(recorder.store.sessions()) == 2


def test_a_restart_goes_on(tmp_path):
	for start in (T0, T0 + 60):
		recorder = Recorder()
		recorder.open(tmp_path / "history.db", 200)
		play(recorder, [payload()], start=start)
		recorder.close()
	store = Store(tmp_path / "history.db")
	assert len(store.samples()) == 2 and len(store.sessions()) == 1
	store.close()


def test_the_oldest_values_go_when_it_is_full(tmp_path):
	store = Store(tmp_path / "history.db", limit_mb=1)
	for part in range(5):
		rows = [(int((T0 + part * 10_000 + i) * 1000), *[1.5 + i] * 6) for i in range(8000)]
		store.write(rows, [(rows[0][0], "landed", None, None, None)], rows[0][0], rows[-1][0], None)
	assert store.size() <= 1024 * 1024
	assert store.samples()[0]["t"] > T0 and store.samples()[-1]["t"] == T0 + 4 * 10_000 + 7999
	assert len(store.events()) == 5  # small, and what the lists show
	assert (tmp_path / "history.db").stat().st_size < 1.5 * 1024 * 1024
	store.close()


def test_a_broken_file_is_put_aside(tmp_path):
	(tmp_path / "history.db").write_bytes(b"not a database" * 100)
	store = Store(tmp_path / "history.db")
	assert store.summary()["sessions"] == 0
	assert [path.read_bytes()[:14] for path in tmp_path.glob("history-broken-*.db")] == [b"not a database"]
	store.close()


def test_a_file_of_a_newer_version_is_left_alone(tmp_path):
	db = sqlite3.connect(tmp_path / "history.db")
	db.execute("PRAGMA user_version = 99")
	db.commit()
	db.close()
	recorder = Recorder()
	recorder.open(tmp_path / "history.db", 200)
	assert recorder.store is None and "newer" in recorder.error
	play(recorder, [payload()])  # no store: nothing happens
	assert list(tmp_path.glob("history-broken-*")) == []


def client(monkeypatch, tmp_path, recorder):
	monkeypatch.setattr(config_store, "CONFIG_PATH", tmp_path / "config.json")
	(tmp_path / "config.json").write_text("{}", encoding="utf-8")
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server, "recorder", recorder)
	return TestClient(server.app)


def test_status_settings_and_delete(monkeypatch, tmp_path, recorder):
	c = client(monkeypatch, tmp_path, recorder)
	play(recorder, [payload(), payload(uec=2000)])
	status = c.get("/api/history").json()
	assert (status["on"], status["sessions"], status["since"], status["error"]) == (True, 1, T0, None) and status["size_mb"] >= 0
	settings = c.post("/api/settings", json={"history": False, "history_limit_mb": 500}).json()
	assert (settings["history"], settings["history_limit_mb"], recorder.on, recorder.store.limit) == (False, 500, False, 500 * 1024 * 1024)
	assert c.post("/api/settings", json={"history_limit_mb": 1}).status_code == 422
	assert c.delete("/api/history").json()["sessions"] == 0
	assert recorder.store.samples() == [] and recorder.store.events() == []


def test_the_page_lists_sessions_with_what_happened(monkeypatch, tmp_path, recorder):
	c = client(monkeypatch, tmp_path, recorder)
	play(recorder, [payload(), payload(uec=2500)])
	later = T0 + 7200
	play(recorder, [payload(uec=2500), payload(uec=2000)], start=later)
	page = c.get("/api/history/page").json()
	assert [session["began"] for session in page["sessions"]] == [later, T0] and page["demo"] is False and page["status"]["sessions"] == 2
	assert page["events"] == [[T0 + 1, "balance", 1500, None, 2500], [later + 1, "balance", -500, None, 2000]]
	newest = c.get("/api/history/page", params={"since": T0 + 3600}).json()
	assert len(newest["sessions"]) == len(newest["events"]) == 1


def test_one_sessions_flight_is_thinned_by_its_peaks(monkeypatch, tmp_path, recorder):
	c = client(monkeypatch, tmp_path, recorder)
	play(recorder, [payload(speed=900.0 if i == 777 else 100.0) for i in range(3000)])
	key = recorder.store.sessions()[0]["id"]
	flight = c.get(f"/api/history/session/{key}").json()
	assert 300 < len(flight["samples"]) <= 601 and max(sample[1] for sample in flight["samples"]) == 900
	assert c.get("/api/history/session/99").status_code == 404


def test_one_session_is_deleted_everywhere_and_the_other_stays(monkeypatch, tmp_path, recorder):
	c = client(monkeypatch, tmp_path, recorder)
	play(recorder, [payload(), payload(uec=2500)])
	play(recorder, [payload(uec=2500), payload(uec=2000)], start=T0 + 7200)
	old = recorder.store.sessions()[1]["id"]
	key = recorder.activity.news(T0 + 7300)
	assert c.delete(f"/api/history/session/{old}").json() == {"ok": True}
	assert [session["began"] for session in recorder.store.sessions()] == [T0 + 7200]
	assert [event["value"] for event in recorder.store.events()] == [-500] and len(recorder.store.samples()) == 2
	assert [event[2] for event in recorder.activity.events] == [-500] and recorder.activity.news(T0 + 7300) != key
	assert c.delete(f"/api/history/session/{old}").status_code == 404


def test_the_demo_has_its_own_sessions_and_deletes_nothing(monkeypatch, tmp_path, recorder):
	c = client(monkeypatch, tmp_path, recorder)
	play(recorder, [payload(), payload(uec=2500)])
	monkeypatch.setitem(server.latest, "demo", True)
	monkeypatch.setattr(server, "demo_store", None)
	page = c.get("/api/history/page").json()
	assert page["demo"] and len(page["sessions"]) == 9 and {"kill", "contract_done", "quantum", "balance"} <= {event[1] for event in page["events"]}
	assert {"wreck", "ship_lost"} <= {event[1] for event in page["events"][-4:]}  # at the top, for the tour
	assert all(any(one["began"] <= event[0] <= one["ended"] for one in page["sessions"]) for event in page["events"])
	assert c.get(f"/api/history/session/{page['sessions'][0]['id']}").json()["samples"]
	assert c.delete("/api/history/session/1").status_code == 409
	assert len(recorder.store.sessions()) == 1


def test_the_graphs_route(monkeypatch, tmp_path, recorder):
	c = client(monkeypatch, tmp_path, recorder)
	play(recorder, [payload()] * 3)
	got = c.get("/api/graph").json()
	assert len(got["samples"]) == got["n"] == 3 and got["events"] == []


def test_needs_the_token_from_other_devices(monkeypatch, tmp_path, recorder):
	c = client(monkeypatch, tmp_path, recorder)
	monkeypatch.setattr(server, "lan_enabled", True)
	monkeypatch.setattr(server, "app_token", "right")
	assert [c.get("/api/history").status_code, c.delete("/api/history").status_code] == [401, 401]
	assert {c.get("/api/history/page").status_code, c.get("/api/history/session/1").status_code, c.delete("/api/history/session/1").status_code} == {401}


def test_the_stream_feeds_it_and_the_demo_does_not(monkeypatch, recorder):
	from src.demo import demo_frame

	async def quiet(_payload):
		await asyncio.sleep(0.001)

	monkeypatch.setattr(server, "broadcast", quiet)
	monkeypatch.setattr(server, "recorder", recorder)
	monkeypatch.setattr(server, "mock_mode", True)  # no look at the game's log

	async def run():
		server.set_frames(())
		await server.post_demo(type("R", (), {"query_params": {}, "cookies": {}})(), server.DemoRequest(on=True))
		await asyncio.sleep(0.3)
		server.stop_demo()
		recorder.flush()
		assert recorder.store.samples() == []
		server.set_frames(demo_frame(20 + i / 20, i + 1) for i in range(20))
		task = asyncio.create_task(server.stream_frames())
		await asyncio.sleep(0.4)
		task.cancel()
		await asyncio.gather(task, return_exceptions=True)
		server.set_frames(())

	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "last_frame_at", None)
	asyncio.run(run())
	recorder.flush()
	assert recorder.store.samples()


def test_the_frame_rate_is_remembered_also_on_foot(recorder):
	recorder.on = False
	on_foot = payload(ship=None)
	play(recorder, [{**on_foot, "info": {**on_foot["info"], "performance": {"fps": fps}}} for fps in (60, 0, 72.456)])
	assert recorder.fps.everything()["samples"] == [[T0, 60], [T0 + 2, 72.46]]  # 0: not known yet
	assert recorder.fps.news()["n"] == 2 and recorder.store.samples() == []
	recorder.clear()
	assert recorder.fps.everything()["samples"] == []
