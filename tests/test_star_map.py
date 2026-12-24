"""The star map: positions out of the game's files, and where the player is on it. The files here are made up."""
import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "gen"))

import pytest
from fastapi.testclient import TestClient

import src.server as server
from src import star_map
from src.star_map import Whereabouts, anchor, find, route
from tests.test_game_assets import fake_p4k

RECORD = {key: record for key, *_, record in star_map.PLACES}


def pack(name, xml):
	"""A .socpak as the game makes them, with a backslash in its names."""
	made = io.BytesIO()
	with zipfile.ZipFile(made, "w") as archive:
		archive.writestr(f"{name}.xml", xml)
		archive.writestr("x/other.xml", "<Other/>")
	return made.getvalue()


def child(key, file, pos, rot="1,0,0,0", inside=""):
	record = f'starMapRecord="{RECORD[key]}"' if key else ""
	return f'<Child name="Data/objectcontainers/pu/{file}.socpak" pos="{pos}" rot="{rot}" {record}><ChildObjectContainers>{inside}</ChildObjectContainers></Child>'


def install(tmp_path):
	moon = child("calliope", "system/stanton/stanton4a", "10,20,0")
	planets = child("microtech", "system/stanton/stanton4", "1000,2000,0", "0,0,0,1", moon) + child("hurston", "system/stanton/stanton1", "500,0,0")
	system = f'<ObjectContainer><ChildObjectContainers>{child("stanton", "system/stanton/stantonstar", "0,0,0", "0.7071,0,0,0.7071", planets)}</ChildObjectContainers></ObjectContainer>'
	place = lambda key, pos: f"<ObjectContainer><ChildObjectContainers>{child(key, 'loc/any', pos)}</ChildObjectContainers></ObjectContainer>"
	folder = star_map.FOLDER
	fake_p4k(tmp_path / "Data.p4k", {f"{folder}stanton\\stantonsystem.socpak": pack("stantonsystem", system),
		f"{folder}stanton\\stanton1.socpak": pack("stanton1", place("everus-harbor", "1,2,3")),
		f"{folder}stanton\\stanton4.socpak": pack("stanton4", place("port-tressler", "1,2,3"))})
	return tmp_path / "Data.p4k"


def test_positions_count_from_the_star_and_turn_with_their_planet(tmp_path):
	places = {place["id"]: place for place in star_map.save(install(tmp_path), tmp_path)}
	assert places["hurston"]["at"] == [500, 0, 0]  # the star's own turn doesn't count
	assert places["calliope"]["at"] == [990, 1980, 0] and places["port-tressler"]["at"] == [999, 1998, 3]
	assert places["everus-harbor"] == {"id": "everus-harbor", "name": "Everus Harbor", "kind": "station", "parent": "hurston", "system": "stanton", "at": [501, 2, 3]}
	assert star_map.load(tmp_path) == list(places.values())


def test_an_old_or_broken_file_is_read_again(tmp_path):
	assert star_map.load(tmp_path) is None
	(tmp_path / star_map.FILE).write_text('{"version": 0, "places": []}', encoding="utf-8")
	assert star_map.load(tmp_path) is None
	(tmp_path / star_map.FILE).write_text("{", encoding="utf-8")
	assert star_map.load(tmp_path) is None
	fake_p4k(tmp_path / "Data.p4k", {"other": b"x"})
	with pytest.raises(ValueError):
		star_map.save(tmp_path / "Data.p4k", tmp_path)


def test_the_table_holds_together():
	assert len(star_map.BY_ID) == len(star_map.PLACES) == len(set(RECORD.values()))
	for key, _, kind, parent, _ in star_map.PLACES:
		assert (kind == "star") == (not parent) and (not parent or parent in star_map.BY_ID), key
		assert star_map.system_of(key) in star_map.SYSTEMS


def test_names_are_found_in_their_system():
	assert find("Hurston") == "hurston" and find("Pyro System") == "pyro" and find("levski") == "levski"
	assert find("Nyx Gateway") is None  # there are two
	assert find("Nyx Gateway", "pyro") == "pyro-nyx-gateway" and find("Nyx Gateway", "stanton") == "stanton-nyx-gateway"
	assert anchor("grim-hex") == "crusader" and anchor("hurston") == "hurston" and anchor("hur-l1") == "hur-l1"
	assert find("Shubin SAL-2", "stanton") is None and find(None) is None


def names(*shown):
	return [(name, name) for name in shown]


def quantum(state="traveling", to="Port Tressler", left=None, eta=30):
	return {"state": state, "destination": to, "remaining_m": left, "eta_seconds": eta}


def test_a_place_and_the_last_known_one():
	where = Whereabouts()
	assert where.news()["place"] is None
	where.update(names("Stanton System", "Stanton", "Hurston", "Lorville"), None, 100)
	assert where.news() == {"system": "stanton", "place": "lorville", "name": "Lorville", "here": True, "since": 100, "jump": None}
	where.update(names("Stanton System", "Stanton", "Hurston", "HDMS-Edmond"), None, 110)
	assert (where.place, where.name, where.here) == ("hurston", "HDMS-Edmond", True)
	where.update(names("Stanton System", "Stanton"), None, 200)
	assert (where.place, where.here, where.since) == ("hurston", False, 110)
	where.update([], None, 210)  # nothing known
	assert where.place == "hurston"
	where.update(names("Pyro System"), None, 300)  # through a gateway
	assert (where.system, where.place) == ("pyro", None)
	where.update(names("Pyro System", "Stanton Gateway"), None, 310)
	assert where.place == "pyro-stanton-gateway"


def test_a_jump_from_start_to_arrival():
	where = Whereabouts()
	where.update(names("Stanton", "Hurston", "Everus Harbor"), quantum("aligning", left=None), 1)
	assert where.jump is None
	where.update(names("Stanton", "Hurston"), quantum(left=40e9), 2)
	where.update(names("Stanton"), quantum(to=None, left=10e9), 3)  # the name isn't in every frame
	jump = where.news()["jump"]
	assert (jump["from"], jump["to"], jump["name"], jump["done"], jump["on"], where.here) == ("everus-harbor", "port-tressler", "Port Tressler", 0.75, True, False)
	where.update(names("Stanton"), quantum(left=0), 4)
	where.update(names("Stanton"), quantum("cooldown", left=0), 5)
	assert (where.place, where.here, where.jump, where.since) == ("port-tressler", False, None, 5)


def test_a_jump_broken_off_and_taken_up_again():
	where = Whereabouts()
	where.update(names("Stanton", "Hurston"), None, 1)
	where.update(names("Stanton"), quantum(left=40e9), 2)
	where.update(names("Stanton"), quantum(left=20e9), 3)
	where.update(names("Stanton"), quantum("cooldown"), 4)
	assert (where.jump["on"], where.jump["done"], where.place) == (False, 0.5, "hurston")
	where.update(names("Stanton"), quantum(left=19e9), 5)
	assert where.jump["from"] == "hurston" and where.jump["done"] == pytest.approx(0.525)
	where.update(names("Stanton"), quantum("idle"), 6)
	where.update(names("Stanton"), quantum(to="Orison", left=30e9), 7)  # elsewhere: from a point nobody knows
	assert (where.jump["from"], where.jump["to"], where.jump["done"]) == (None, "orison", 0)
	where.update(names("Stanton", "Crusader", "Orison"), quantum("idle"), 8)
	assert where.jump is None and where.here


def test_a_destination_without_a_place_of_its_own():
	where = Whereabouts()
	where.update(names("Stanton", "Hurston"), None, 1)
	where.update(names("Stanton"), quantum(to="OM-3", left=4e6), 2)
	where.update(names("Stanton"), quantum(to="OM-3", left=0), 3)
	assert where.news()["jump"]["to"] is None and where.news()["jump"]["name"] == "OM-3"
	where.update(names("Stanton"), quantum("cooldown"), 4)
	assert (where.place, where.jump) == ("hurston", None)


def test_the_last_place_is_there_after_a_start(tmp_path):
	path = tmp_path / "last-place.json"
	where = Whereabouts(path)
	where.update(names("Stanton", "Hurston", "Lorville"), None, 1000)
	where.update([], None, 1010, playing=False)
	assert not where.here
	again = Whereabouts(path)
	assert again.news() == {"system": "stanton", "place": "lorville", "name": "Lorville", "here": False, "since": 1000, "jump": None}
	path.write_text(json.dumps({"system": "stanton", "place": "atlantis", "name": "x", "since": 1}), encoding="utf-8")
	assert Whereabouts(path).place is None


def test_todays_route(tmp_path):
	where = Whereabouts(tmp_path / "last-place.json")
	for t, shown in ((10, ("Stanton", "Crusader", "Orison")), (100, ("Stanton", "Hurston", "Lorville")), (101, ("Stanton", "Hurston")), (102, ("Stanton", "Hurston", "Arial")), (103, ("Stanton",)),
			(200, ("Stanton", "Pyro Gateway")), (300, ("Pyro System", "Stanton Gateway")), (400, ("Pyro System", "Bloom", "Orbituary"))):
		where.update(names(*shown), None, t)
	assert route(where.stops, 50) == [["hurston", "stanton-pyro-gateway"], ["pyro-stanton-gateway", "bloom"]]
	where.update(names("Pyro System"), quantum(to="Checkmate", left=5e9), 500)
	where.update(names("Pyro System"), quantum(to="Checkmate", left=0), 510)
	where.update(names("Pyro System"), quantum("cooldown"), 511)
	assert route(where.stops, 450) == [["checkmate"]]
	assert Whereabouts(tmp_path / "last-place.json").stops == where.stops


@pytest.fixture
def client(monkeypatch, tmp_path):
	monkeypatch.setattr(server, "lan_enabled", False)
	monkeypatch.setattr(server, "frames", ())
	monkeypatch.setattr(server.app_paths, "assets_dir", lambda: tmp_path)
	monkeypatch.setattr(server, "star_map_job", {"running": False, "error": None})
	monkeypatch.setattr(server, "whereabouts", Whereabouts())
	monkeypatch.setitem(server.latest, "demo", False)
	return TestClient(server.app)


def test_routes(client, tmp_path, monkeypatch):
	assert client.get("/api/map").json() == {"places": [], "reading": False, "error": None}
	server.read_star_map(install(tmp_path))
	assert len(client.get("/api/map").json()["places"]) == 6
	server.read_star_map(tmp_path / "nowhere")
	told = client.get("/api/map").json()
	assert told["error"] and len(told["places"]) == 6 and not told["reading"]  # the old ones stay
	monkeypatch.setitem(server.star_map_job, "error", None)
	assert client.get("/api/map/route").json() == {"route": []}
	monkeypatch.setattr(server, "lan_enabled", True)
	assert client.get("/api/map").status_code == 401 and client.get("/api/map/route").status_code == 401


def test_read_at_start_from_the_stored_or_the_found_game(client, tmp_path, monkeypatch):
	read, stored = [], {}
	monkeypatch.setattr(server, "read_star_map", read.append)
	monkeypatch.setattr(server.threading, "Thread", lambda target, args, daemon: type("Now", (), {"start": lambda self: target(*args)})())
	monkeypatch.setattr(server.config_store, "load_config", lambda: stored)
	monkeypatch.setattr(server.game_assets, "find_installs", lambda: [])
	server.star_map_at_start()
	assert read == [] and not server.star_map_job["running"]
	monkeypatch.setattr(server.game_assets, "find_installs", lambda: [{"channel": "LIVE", "p4k": "found"}])
	server.star_map_at_start()
	stored["game_p4k"] = str(tmp_path / "Data.p4k")
	(tmp_path / "Data.p4k").write_bytes(b"")
	server.star_map_at_start()
	assert read == ["found", stored["game_p4k"]]
