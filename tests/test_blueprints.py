"""The blueprints received: read from the game's logs, tied to their contract, and kept."""
import pytest
from fastapi.testclient import TestClient

from src import config_store, server
from src.blueprints import Blueprints
from src.game_log import LogEvents, earlier_events
from src.history import Store
from tests.test_activity import ME, MISSIONS, T0, accept, add, end, ended, line, log, login  # noqa: F401 (log: a fixture)


def received(seconds, name):
	return line(seconds, "SHUDEvent_OnNotification", f'Added notification "Received Blueprint: {name}: " [4] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: []')


def environment(name="PUB"):
	return line(0, "X", "").replace("[Notice] <X>  [Team_X]", f"[Trace] Environment:   {name}")


def told(log):
	reader = LogEvents(lambda: [log], T0)
	reader.read(T0)
	return reader, [(at - T0, text, about) for at, kind, text, about in reader.found if kind == "blueprint"]


def test_a_blueprint_belongs_to_the_contract_that_just_ended(log):
	add(log, environment(), login(), accept(2, MISSIONS[0], "Haul"), accept(2, MISSIONS[1], "Patrol"), accept(2, MISSIONS[2], "Someone", "X_Bounty_Y"),
		ended(10, MISSIONS[0], "COMPLETED"), end(10, MISSIONS[0], "Complete"), received(11, 'S71 "Camo" Rifle'), received(11, "Core: Big"), received(11, "Core: Big"), received(40, "Lost"),
		ended(50, MISSIONS[1], "FAILED"), received(51, "None"), ended(60, MISSIONS[2], "COMPLETED"), received(61, "Arms"),
		ended(62, MISSIONS[3], "COMPLETED"), received(63, "Either"), ended(80, MISSIONS[4], "COMPLETED"), received(81, "Untitled"))
	reader, found = told(log)
	haul = {"ended": T0 + 10, "contract": "Haul"}
	assert found == [(11, 'S71 "Camo" Rifle', haul), (11, "Core: Big", haul), (40, "Lost", None), (51, "None", None), (61, "Arms", {"ended": T0 + 60, "contract": "Bounty"}), (63, "Either", None), (81, "Untitled", {"ended": T0 + 80})]
	assert reader.blueprints[0] == (T0 + 11, 'S71 "Camo" Rifle', "Haul", ME, "5")


def test_the_test_servers_do_not_count(log):
	add(log, environment("PTU"), login(), received(5, "Core"))
	reader, found = told(log)
	assert len(found) == 1 and not reader.blueprints


def test_the_list_is_read_from_all_logs_and_kept_without_them(log, tmp_path):
	(tmp_path / "logbackups").mkdir()
	old = tmp_path / "logbackups" / "Game Build(1).log"
	old.write_text(line(0, "Init", "Log started") + environment() + login() + received(5, "Core") + received(6, "Legs"))
	add(log, environment(), login(50), received(60, "Core"), received(61, "Arms"))
	prints = Blueprints()
	prints.open(tmp_path / "blueprints.json")
	prints.catch_up([log, tmp_path / "logbackups" / ".." / "Game.log"])
	assert [(one["name"], one["t"] - T0) for one in prints.everything()] == [("Arms", 61), ("Legs", 6), ("Core", 5)]
	assert prints.everything()[2]["again"] == [[T0 + 60, None]]
	old.unlink()
	log.unlink()
	again = Blueprints()
	again.open(tmp_path / "blueprints.json")
	again.catch_up([log])
	assert again.everything() == prints.everything()
	assert again.add([(T0 + 70, "Core", None, ME, "5")]) is False and again.add([(T0 + 70, "Helmet", "Haul", ME, "5")]) is True
	(tmp_path / "blueprints.json").write_text("{", encoding="utf-8")
	again.open(tmp_path / "blueprints.json")
	assert len(again.everything()) == 4  # damaged: the backup copy has them
	(tmp_path / "blueprints.backup.json").write_text("[]", encoding="utf-8")
	again.open(tmp_path / "blueprints.json")
	assert again.everything() == [] and again.read_to == 0  # both damaged: all logs are read again


def test_a_new_character_keeps_them_and_another_account_is_left_out():
	prints = Blueprints()
	assert prints.everything() == []
	prints.add([(1, "Core", None, "old", "5"), (2, "Legs", None, "old", "5"), (3, "Core", "Haul", "new", "5"), (2, "Arms", None, "x", "6")])
	assert [(one["name"], one["t"]) for one in prints.everything()] == [("Legs", 2), ("Core", 1)]
	prints.add([], played=[(9, "6", "x")])
	assert [one["name"] for one in prints.everything()] == ["Arms"]


def test_a_wipe_is_noted_and_undone(tmp_path):
	prints = Blueprints()
	prints.open(tmp_path / "blueprints.json")
	prints.add([(5, "Core", None, "a", "5")])
	prints.wipe(10)
	prints.wipe(20)
	again = Blueprints()
	again.open(tmp_path / "blueprints.json")
	told = again.told_wipes()
	assert [one["at"] for one in told] == [20, 10] and len(again.everything()) == 1  # nothing is deleted
	assert again.undo_wipe(told[0]["id"]) is True and again.undo_wipe(told[0]["id"]) is False and len(again.told_wipes()) == 1
	again.add([], played=[(99, "6", "x")])
	assert again.told_wipes() == []  # another account's


def test_a_list_from_before_wipes_is_read_from_the_logs_once_more(tmp_path):
	(tmp_path / "blueprints.json").write_text('{"read_to": 9, "last": [5, "5", "a"], "blueprints": [[5, "Core", null, "a", "5"]]}', encoding="utf-8")
	prints = Blueprints()
	prints.open(tmp_path / "blueprints.json")
	assert prints.read_to == 0 and prints.everything() == [{"name": "Core", "t": 5, "contract": None}]


def test_a_wipe_that_cannot_be_saved_is_not_shown(tmp_path, monkeypatch):
	prints = Blueprints()
	prints.add([(5, "Core", None, "a", "5")])
	def full():
		raise OSError("full")
	monkeypatch.setattr(prints, "_save", full)
	with pytest.raises(OSError):
		prints.wipe(10)
	assert prints.told_wipes() == []


def test_saved_sessions_get_their_blueprints_once(log, tmp_path):
	add(log, environment(), login(), accept(2, MISSIONS[0], "Haul"), ended(10, MISSIONS[0], "COMPLETED"), received(11, "Core"))
	store = Store(tmp_path / "history.db")
	store.write([], [], int(T0 * 1000), int((T0 + 20) * 1000), T0)
	found = earlier_events([log], T0 - 9, T0 + 100, {}, [(T0, T0 + 20)])
	assert store.fill_events(found) == [(T0 + 11, "blueprint", "Core")] and store.fill_events(found) == []
	assert store.page()["events"] == [[T0 + 11, "blueprint", None, "Core", None, {"ended": T0 + 10, "contract": "Haul"}]]
	store.close()


def test_wipes_over_the_api(monkeypatch, tmp_path):
	monkeypatch.setattr(config_store, "CONFIG_PATH", tmp_path / "config.json")
	(tmp_path / "config.json").write_text("{}", encoding="utf-8")
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "blueprints", Blueprints())
	monkeypatch.setitem(server.latest, "demo", False)
	server.blueprints.add([(5, "Core", None, "a", "5")])
	c = TestClient(server.app)
	assert c.post("/api/blueprints/wipes", json={"at": 10}).json() == {"ok": True}
	wipe, = c.get("/api/blueprints").json()["wipes"]
	assert wipe["at"] == 10
	assert [c.delete(f"/api/blueprints/wipes/{wipe['id']}").status_code for _ in range(2)] == [200, 404]
	assert c.post("/api/blueprints/wipes", json={"at": -1}).status_code == 422
	monkeypatch.setitem(server.latest, "demo", True)
	assert c.post("/api/blueprints/wipes", json={"at": 10}).status_code == 409
