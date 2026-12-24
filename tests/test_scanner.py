"""Screen reading with drawn pictures: the game's own never go into the repository."""
import io
import json
import random
import sys
import time
from pathlib import Path

import pytest
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "gen")]

from src import hud_reader, panel_reader, scanner, screen_reader, signatures
from src.demo import SCANS, demo_scan


def test_signatures_name_mineral_and_count():
	assert signatures.identify(10800)[0] == {"name": "Bexalite", "count": 3, "ship": True}
	assert [match["name"] for match in signatures.identify(12000)] == ["Hand mining", "Ground vehicle", "Salvage panels"]
	assert signatures.identify(3171) == []
	assert signatures.identify(3170 * 3) == []  # Quantainium clusters have two rocks at most


def game_picture(number, at=(620, 300), angle=0):
	"""A dim, noisy ground with the marker on it, about as large as at 1440p."""
	rng = random.Random(4)
	picture = Image.effect_noise((1200, 640), 40).convert("RGB").filter(ImageFilter.GaussianBlur(2)).point(lambda value: value // 2)
	k = 4
	box = Image.new("RGBA", (110 * k, 30 * k), (0, 0, 0, 0))
	draw = ImageDraw.Draw(box)
	draw.rounded_rectangle([0, 4 * k, 104 * k, 26 * k], 3 * k, fill=(190, 120, 40, 110))
	white = (255, 250, 240, 255)
	draw.ellipse([8 * k, 20 * k, 28 * k, 25 * k], fill=white)
	draw.polygon([(13 * k, 12 * k), (23 * k, 12 * k), (18 * k, 21 * k)], fill=white)
	draw.ellipse([12 * k, 4 * k, 24 * k, 16 * k], fill=white)
	draw.ellipse([15.5 * k, 7.5 * k, 20.5 * k, 12.5 * k], fill=(120, 75, 25, 255))
	try:
		font = ImageFont.truetype("bahnschrift.ttf", 15.5 * k)
		font.set_variation_by_name("Bold Condensed")
	except OSError:
		pytest.skip("needs Windows' Bahnschrift to draw the marker")
	draw.text((35 * k, 21.5 * k), f"{number:,}", font=font, fill=white, anchor="ls")
	box = box.rotate(angle, Image.BICUBIC).resize((110, 30), Image.LANCZOS)
	picture.paste(box, at, box)
	for _ in range(60):
		x, y = rng.randrange(1190), rng.randrange(630)
		if not (at[0] - 9 < x < at[0] + 110 and at[1] - 9 < y < at[1] + 30):
			ImageDraw.Draw(picture).ellipse([x, y, x + rng.randrange(2, 9), y + rng.randrange(2, 9)], fill=(230, 220, 190))
	return picture


@pytest.mark.parametrize("number", [3170, 10800, 21350])
def test_reads_the_marker_and_where_it_is(number):
	found = screen_reader.read_signature(game_picture(number), scanner.known)
	assert found and found[0] == number
	x, y, size = found[2]
	assert abs(x - 628) <= 3 and abs(y - 304) <= 4 and 17 <= size <= 25


def test_no_marker_reads_nothing():
	assert screen_reader.read_signature(game_picture(3170).crop((0, 0, 600, 640)), scanner.known) is None


def test_looker_confirms_and_then_looks_near_the_last_place():
	picture = Image.new("RGB", (1400, 900))
	picture.paste(game_picture(10800), (100, 100))
	areas = []

	def grab(area):
		areas.append(area)
		return picture.crop(area)
	looker = scanner.Looker(grab)
	assert looker.look((0, 0, 1400, 900)) is None  # one look alone doesn't count
	assert looker.look((0, 0, 1400, 900)) == 10800
	assert len(areas) == 2 and areas[1][2] - areas[1][0] < 500 < areas[0][2] - areas[0][0]


def test_the_middle_is_searched_first_and_the_rest_every_second_time():
	areas = []
	looker = scanner.Looker(lambda area: areas.append(area[2] - area[0]), lambda *_: None)
	for _ in range(4):
		looker.look((0, 0, 1000, 1000))
	assert areas == [460, 460, 840, 460, 460, 840]


def test_a_new_number_is_confirmed_at_once():
	readings = iter([(3170, 0.9, (50, 50, 20), 2), (3170, 0.9, (50, 50, 20), 2)])
	asked = []

	def read(image, known, before=None):
		asked.append(before)
		return next(readings)
	looker, vtol = scanner.Looker(lambda area: area, read), scanner.VtolLooker(None)
	assert looker.look((0, 0, 1000, 1000)) is None and looker.open
	assert scanner.pause(["signature"], vtol, 4, looker) == scanner.FOLLOW_S
	assert looker.look((0, 0, 1000, 1000)) == 3170 and not looker.open
	assert asked == [None, (20, 2)]  # the second look: only that size and that kind of digits
	assert scanner.pause(["signature"], vtol, 4, looker) == 1.5


def test_the_rock_has_a_worker_of_its_own():
	started, said = [], []

	def start():
		started.append(FakeProcess(['{"rock": null, "panel": false}\n', '{"rock": {"name": "Iron"}, "panel": true}\n']))
		return started[-1]
	helper = scanner.RockHelper(said.append, start)
	state = {"jobs": ["scan", "vtol"], "areas": {"rock": [0, 0, 1, 1]}}
	helper.want(state)
	helper.want(state)
	time.sleep(0.1)
	assert len(started) == 1 and started[0].stdin.getvalue().count("\n") == 1  # one worker, told once
	assert json.loads(started[0].stdin.getvalue()) == {"jobs": ["rock"], "areas": state["areas"]}
	assert said == [{"rock": {"name": "Iron"}}] and helper.panel
	helper.want({"jobs": ["vtol"], "areas": {}})
	assert started[0].code is not None and not helper.panel


def test_the_signature_is_left_out_only_while_the_rock_panel_shows():
	assert scanner.own_jobs(["scan", "vtol"], False) == ["signature", "vtol"]
	assert scanner.own_jobs(["scan", "vtol"], True) == ["vtol"]
	assert scanner.own_jobs(["rock"], False) == ["rock"]  # the helper itself


def test_confirm_needs_two_equal_readings():
	confirm = scanner.Confirm()
	assert [confirm.update(n) for n in (3170, 3185, None, 3185, None, 3185)] == [None, None, None, 3185, None, 3185]


class FakeProcess:
	def __init__(self, lines):
		self.stdin, self.stdout, self.code = io.StringIO(), lines, None

	def poll(self):
		return self.code

	def terminate(self):
		self.code = 1


def test_scanner_runs_the_worker_only_while_wanted():
	now, started = [100.0], []

	def spawn():
		started.append(FakeProcess([]))
		return started[-1]
	watch = scanner.Scanner(spawn=spawn, clock=lambda: now[0])
	watch.want(set())
	assert not started
	watch.want({"scan"})
	watch.want({"scan"})
	assert len(started) == 1
	now[0] += 5
	watch.want(set())
	assert started[0].code is None  # a short change of the seat mode
	now[0] += 6
	watch.want(set())
	assert started[0].code == 1


def test_scanner_keeps_a_reading_for_a_while_and_a_typed_one_until_cleared():
	now = [0.0]
	watch = scanner.Scanner(spawn=lambda: None, clock=lambda: now[0])
	watch._listen(process := FakeProcess(['{"signature": 3170}\n']))
	assert watch.info() is None  # not the current worker
	watch.process = process
	watch._listen(FakeProcess([]))
	process.stdout = ['nonsense\n', '{"signature": null}\n', '{"signature": 6340}\n']
	watch._listen(process)
	assert watch.info() == {"signature": 6340, "matches": [{"name": "Quantainium", "count": 2, "ship": True}], "typed": False}
	now[0] = 21
	assert watch.info() is None
	watch.set(10800, typed=True)
	now[0] = 900
	assert watch.info()["typed"]
	watch.set(None, typed=True)
	assert watch.info() is None


def rock_picture(name="IRON (ORE)", values=("5342", "24%", "32.05"), at=(700, 300), cap=15):
	"""The panel in Bahnschrift, near enough to the game's font but for its 6 and 9, on a dark, uneven ground, 1440 px high."""
	try:
		font = ImageFont.truetype("bahnschrift.ttf", round(cap * 1.42))
		font.set_variation_by_name("Bold")
	except OSError:
		pytest.skip("needs Windows' Bahnschrift to draw the panel")
	picture = Image.effect_noise((1500, 900), 30).convert("RGB").filter(ImageFilter.GaussianBlur(3)).point(lambda value: value // 3)
	draw = ImageDraw.Draw(picture)
	for row, (label, value) in enumerate(zip((name, *panel_reader.LABELS), ("", *values))):
		y = at[1] + round(row * 2.3 * cap)
		draw.text((at[0], y), label, font=font, fill=(255, 200, 150), anchor="ls")
		draw.text((at[0] + 21 * cap, y), value, font=font, fill=(255, 255, 255), anchor="rs")
	return picture


def test_reads_a_drawn_rock_panel():
	rock = panel_reader.read_panel(rock_picture(), 1440)
	assert rock and {key: rock[key] for key in ("name", "mass", "resistance")} == {"name": "Iron", "mass": 5342, "resistance": 24}


@pytest.mark.parametrize("line, name", [("RAW SILICON", "Silicon"), ("RAW ICE", "Ice")])
def test_names_that_start_alike_are_told_apart(line, name):
	picture = rock_picture(name=line)
	labels = panel_reader.find_labels(panel_reader.bright_channel(picture), [cap * 1440 for cap in panel_reader.CAPS])
	assert panel_reader.read_name(panel_reader.bright_channel(picture), labels) == name


def test_the_panel_is_found_among_a_lot_of_other_text():
	"""The label was only 44th in the rough order in a busy picture (2026-12-23)."""
	picture = rock_picture()
	draw, font = ImageDraw.Draw(picture), ImageFont.truetype("bahnschrift.ttf", 21)
	for row in range(12):
		draw.text((60, 60 + row * 60), "HEPHAESTANITE RESIST INERT MATERIALS", font=font, fill=(255, 220, 190))
	labels = panel_reader.find_labels(panel_reader.bright_channel(picture), [cap * 1440 for cap in panel_reader.CAPS])
	assert labels and abs(labels[1].x - 700) < 12


def test_no_panel_reads_nothing():
	assert panel_reader.read_panel(rock_picture().crop((0, 420, 1500, 900)), 1440) is None


def test_words_are_found_where_they_are():
	picture = Image.new("L", (900, 500), 40)
	mark = panel_reader.word("RESISTANCE:", 14)
	picture.paste(220, (510, 333), mark)
	share, x, y, cap, _ = panel_reader.find_word(picture, "RESISTANCE:", (12, 14, 16), (0.85, 1, 1.12))[0]
	assert share > 0.8 and abs(x - 510) <= 4 and abs(y - 333) <= 3 and cap == 14


def test_counts_add_up():
	layers = [0b1011, 0b0011, 0b0110, 0b1010, 0b0010]
	digits = panel_reader._counts(layers)
	assert [sum((digit >> bit & 1) << place for place, digit in enumerate(digits)) for bit in range(4)] == [2, 5, 1, 2]


def test_a_rock_counts_after_two_equal_readings_and_a_new_mass_starts_over():
	confirm = scanner.ConfirmRock()
	reading = {"name": "Iron", "mass": 500, "resistance": None, "instability": 3.5}
	assert confirm.update(reading) is None
	assert confirm.update({**reading, "instability": 8.5}) == {"name": "Iron", "mass": 500, "resistance": None, "instability": None}
	assert confirm.update({**reading, "mass": None, "instability": 8.5})["instability"] == 8.5
	assert confirm.update({**reading, "mass": 700}) is None


def test_a_rock_value_gets_its_second_look_at_once():
	class Spot:
		x, y, cap = 10, 10, 12
	found = {"name": None, "mass": 500, "resistance": None, "instability": None, "labels": [Spot, Spot, Spot], "size": 1}
	looker = scanner.RockLooker(lambda area: area, lambda *_: found)
	looker.look((0, 0, 1000, 1000))
	assert scanner.pause(["rock"], None, 4, None, looker) == scanner.FOLLOW_S
	looker.look((0, 0, 1000, 1000))
	assert scanner.pause(["rock"], None, 4, None, looker) == 4


def test_nothing_of_the_last_rock_stays_beside_the_next_ones_values():
	confirm = scanner.ConfirmRock()
	first = {"name": "Iron", "mass": None, "resistance": 24, "instability": 3.5}
	second = {"name": None, "mass": None, "resistance": 31, "instability": None}
	confirm.update(first)
	assert confirm.update(first)["instability"] == 3.5
	confirm.update(second)
	assert confirm.update(second) == {"name": None, "mass": None, "resistance": 31, "instability": None}
	# A value that changes on the same rock leaves the ones that are still read.
	confirm.update({**second, "name": "Tin"})
	confirm.update({**second, "name": "Tin", "resistance": 30})
	assert confirm.update({**second, "name": "Tin", "resistance": 30}) == {"name": "Tin", "mass": None, "resistance": 30, "instability": None}


def test_the_next_rock_starts_over_after_the_panel_was_gone():
	class Spot:
		x, y, cap = 10, 10, 12
	reading = {"name": "Iron", "mass": 500, "resistance": 24, "instability": 3.5, "labels": [Spot, Spot, Spot], "size": 1}
	seen = [reading, reading, None, reading, None, None, {**reading, "mass": None, "resistance": None}]
	shown = []
	for found in seen:
		looker = shown[-1][0] if shown else scanner.RockLooker(lambda area: area, None)
		looker.read = lambda *_, found=found: found
		shown.append((looker, looker.look((0, 0, 1000, 1000))))
	assert shown[3][1]["mass"] == 500  # missed once: still the same rock
	assert shown[6][1] is None


def test_rock_looker_goes_back_to_the_last_place():
	areas = []

	class Spot:
		def __init__(self, y):
			self.x, self.y, self.cap = 900, y, 14

	def read(image, height, size, caps):
		areas.append((image, size, len(caps)))
		return {"name": "Iron", "mass": 500, "resistance": 1, "instability": 2.0, "size": 0.88, "labels": [Spot(300), Spot(330), Spot(360)]}
	looker = scanner.RockLooker(lambda area: area, read)
	assert looker.look((0, 0, 2560, 1440)) is None
	assert looker.look((0, 0, 2560, 1440))["mass"] == 500
	assert areas[1][1:] == (0.88, 3) and areas[1][0][2] - areas[1][0][0] < 500


def test_scanner_passes_a_rock_on_for_a_while():
	now = [0.0]
	watch = scanner.Scanner(spawn=lambda: None, clock=lambda: now[0])
	watch.process = process = FakeProcess(['{"signature": null, "rock": {"mass": 500}}\n'])
	watch._listen(process)
	assert watch.rock_info() == {"mass": 500} and watch.info() is None
	now[0] = 21
	assert watch.rock_info() is None


def test_demo_always_has_the_next_scan_soon():
	for number, _ in SCANS:
		assert signatures.identify(number)
	shown = [demo_scan(second)[0] for second in range(100)]
	assert set(shown) == {None, *(number for number, _ in SCANS)} and shown.count(None) <= 15
	assert demo_scan(2)[1]["name"] == "Bexalite"


def hud_picture(on, coupled=True, colour=(120, 190, 255), cap=12, at=(500, 420)):
	"""The fuel lines and the symbols above them, as large as at 1440p."""
	picture = Image.effect_noise((1000, 700), 24).convert("RGB").filter(ImageFilter.GaussianBlur(3)).point(lambda value: value // 4)
	for row, text in enumerate(hud_reader.FUEL):
		mark = panel_reader.word(text, cap, 1.1, 0.16)
		picture.paste(colour, (at[0], at[1] + round(row * 1.6 * cap)), mark)
	x, y = at[0] + round(2.1 * cap), at[1] - round(8.5 * cap)
	if coupled:
		draw = ImageDraw.Draw(picture)
		draw.ellipse([x - 8, y - 6, x + 8, y + 10], outline=colour, width=3)
		draw.line([x, y + 2, x, y - 13], fill=colour, width=3)
	if on:
		pattern = hud_reader.vtol_patterns()[hud_reader.SYMBOL]
		low, high = min(pattern.values), max(pattern.values)
		picture.paste(colour, (x - 12, y - 40), Image.frombytes("L", pattern.size, bytes(round((value - low) / (high - low) * 255) for value in pattern.values)))
	return picture


@pytest.mark.parametrize("on", [True, False])
def test_reads_the_vtol_symbol_above_the_fuel_lines(on):
	found = hud_reader.read_vtol(hud_picture(on), 1440)
	assert found and found[0] is on and abs(found[1].x - 500) < 6


def test_no_fuel_lines_say_nothing_about_vtol():
	assert hud_reader.read_vtol(hud_picture(True).crop((0, 0, 1000, 400)), 1440) is None


def test_vtol_needs_two_equal_looks():
	class Spot:
		x, y, cap = 200, 300, 12
	states = [(True, Spot), (True, Spot), (None, Spot), (False, Spot), None, (False, Spot)]
	looker = scanner.VtolLooker(lambda area: None, lambda image, height, caps: states[0])
	seen = []
	while states:
		seen.append(looker.look((0, 0, 2560, 1440)))
		states.pop(0)
	assert seen == [None, "on", None, None, None, "off"]


def test_an_area_is_the_only_place_looked_at():
	areas = []
	lookers = scanner.Looker(lambda area: areas.append(area), lambda *_: None), scanner.RockLooker(lambda area: areas.append(area), lambda *_: None), \
		scanner.VtolLooker(lambda area: areas.append(area), lambda *_: None, lambda *_: (None, None))
	drawn = {"signature": [0, 0, 0.5, 0.5], "rock": [0.5, 0.5, 1, 1], "vtol": [0.25, 0.25, 0.5, 0.75]}
	line = scanner.look_for(["rock", "signature", "vtol"], drawn, (100, 0, 1100, 800), lookers)
	assert line == {"rock": None, "panel": False, "signature": None, "vtol": None}
	assert areas == [(600, 400, 1100, 800), (100, 0, 600, 400), (350, 200, 600, 600), (300, 200, 650, 640)]  # VTOL is also searched by itself


def test_a_frame_for_another_ship_does_not_hide_vtol():
	picture = Image.new("RGB", (2560, 1440))
	picture.paste(hud_picture(True), (300, 350))
	looker = scanner.VtolLooker(lambda area: picture.crop(area))
	looker.area = [0.6, 0.1, 0.7, 0.2]
	assert [looker.look((0, 0, 2560, 1440)) for _ in range(2)] == [None, "on"]


def test_vtol_stays_known_until_the_ship_changes():
	now = [0.0]
	watch = scanner.Scanner(spawn=lambda: FakeProcess([]), clock=lambda: now[0])
	watch.want({"vtol"}, "Galaxy")
	watch.process.stdout = ['{"vtol": "on"}\n', '{"vtol": null}\n', '{}\n']
	watch._listen(watch.process)
	now[0] = 600
	watch.want({"vtol"}, "Galaxy")
	assert watch.vtol_state() == "on"
	watch.want({"vtol"}, "Aurora")
	assert watch.vtol_state() is None


def test_orders_reach_the_worker_only_when_they_change():
	process = FakeProcess([])
	watch = scanner.Scanner(spawn=lambda: process, clock=lambda: 0.0)
	watch.want({"vtol"}, "Galaxy")
	watch.want({"vtol"}, "Galaxy")
	watch.areas = {"vtol": [0, 0, 1, 1]}
	watch.want({"vtol"}, "Galaxy")
	assert [json.loads(line) for line in process.stdin.getvalue().splitlines()] == [{"jobs": ["vtol"], "areas": {}, "taught": {}}, {"jobs": ["vtol"], "areas": {"vtol": [0, 0, 1, 1]}, "taught": {}}]
	state = {}
	scanner.orders(state, process.stdin.getvalue().splitlines() + ["nonsense"])
	assert state["areas"] and state["over"]


def test_vtol_off_only_counts_in_a_ship_that_had_it_on(monkeypatch):
	import src.server as server
	saved = {}
	monkeypatch.setattr(server.config_store, "update_config", saved.update)
	monkeypatch.setattr(server, "vtol_ships", set())
	monkeypatch.setattr(server, "vtol_unsent", False)
	monkeypatch.setattr(server, "scanner", watch := scanner.Scanner(spawn=lambda: None, clock=lambda: 0.0))

	def read(ship, seen, sent=None, flying=True):
		watch.ship, watch.vtol = ship, seen
		flight, states = {"vtol": sent}, {}
		server.read_vtol(ship, flight, states, flying)
		return flight["vtol"], states.get("vtol")
	assert read("Galaxy", "off") == (None, None)
	assert read("Galaxy", "on") == ("deployed", "deployed") and saved == {"vtol_ships": ["Galaxy"]}
	assert read("Galaxy", "off") == ("retracted", "retracted")
	assert read("Aurora", "off") == (None, None)
	assert read("Galaxy", "on", sent="retracted") == ("retracted", None)  # the telemetry knows better
	assert read("Galaxy", "off", flying=False) == (None, None) and not server.vtol_unsent  # in a turret


def test_who_flies_sees_the_flight_hud_whatever_the_seat():
	import src.server as server
	from sc.game.telemetry.v1 import api_pb2
	t = server.types_pb2

	def frame(role, mode, flight=True, turret=False):
		made = api_pb2.TelemetryStreamResponse()
		made.actor.state.crew_role, made.actor.state.operator_mode = role, mode
		if flight:
			made.vehicle.state.flight.SetInParent()
		if turret:
			made.turret.SetInParent()
		return made
	flight, guns = t.ACTOR_OPERATOR_MODE_FLIGHT, t.ACTOR_OPERATOR_MODE_COMBAT
	assert server.at_the_stick(frame(t.ACTOR_CREW_ROLE_PILOT, flight))
	assert server.at_the_stick(frame(t.ACTOR_CREW_ROLE_CREW, flight))  # a co-pilot who flies
	assert not server.at_the_stick(frame(t.ACTOR_CREW_ROLE_CREW, flight, flight=False))  # one who doesn't
	assert not server.at_the_stick(frame(t.ACTOR_CREW_ROLE_PILOT, t.ACTOR_OPERATOR_MODE_TURRET))
	assert not server.at_the_stick(frame(t.ACTOR_CREW_ROLE_GUNNER, guns))
	assert not server.at_the_stick(frame(t.ACTOR_CREW_ROLE_CREW, guns, turret=True))
	assert server.in_turret(frame(t.ACTOR_CREW_ROLE_CREW, guns, turret=True))
	assert not server.in_turret(frame(t.ACTOR_CREW_ROLE_CREW, flight))


def test_areas_are_saved_and_cleared(monkeypatch, tmp_path):
	import src.server as server
	from fastapi.testclient import TestClient
	monkeypatch.setattr(server.config_store, "CONFIG_PATH", tmp_path / "config.json")
	monkeypatch.setattr(server, "scanner", scanner.Scanner(spawn=lambda: None))
	monkeypatch.setattr(server, "lan_enabled", False)
	client = TestClient(server.app)
	send = lambda **body: client.post("/api/scan/area", json=body)
	assert send(part="rock", area=[0.5, 0.2, 0.9, 0.8]).json()["scan_areas"] == {"rock": [0.5, 0.2, 0.9, 0.8]}
	assert server.scanner.areas == {"rock": [0.5, 0.2, 0.9, 0.8]}
	assert send(part="rock", area=[0.5, 0.2, 0.503, 0.8]).status_code == 400
	assert send(part="rock", area=[0.5, 0.2, 1.4, 0.8]).status_code == 422
	assert send(part="rock", area=None).json()["scan_areas"] == {}


def test_trying_a_picture_out():
	buffer = io.BytesIO()
	picture = Image.new("RGB", (2560, 1440))
	picture.paste(hud_picture(True), (600, 300))
	picture.save(buffer, "PNG")
	assert scanner.try_out(buffer.getvalue(), "vtol", None) == {"vtol": True}
	assert scanner.try_out(buffer.getvalue(), "vtol", [0.42, 0.37, 0.46, 0.46]) == {"vtol": True}
	assert scanner.try_out(buffer.getvalue(), "vtol", [0.6, 0.1, 0.7, 0.2]) == {"vtol": True}  # found by itself
	with pytest.raises(ValueError):
		scanner.try_out(b"no picture", "vtol", None)


def test_vtol_is_followed_when_the_hud_jumps():
	picture = [Image.new("RGB", (2560, 1440))]
	picture[0].paste(hud_picture(True), (300, 350))
	jumped = Image.new("RGB", (2560, 1440))
	jumped.paste(hud_picture(True), (390, 290))
	looker = scanner.VtolLooker(lambda area: picture[0].crop(area))
	assert [looker.look((0, 0, 2560, 1440)) for _ in range(2)] == [None, "on"]
	picture[0] = jumped
	assert looker.look((0, 0, 2560, 1440)) == "on"


@pytest.mark.parametrize("coupled", [True, False])
def test_in_a_frame_only_the_vtol_symbol_counts(coupled):
	read = lambda on, box: hud_reader.read_frame(hud_picture(on, coupled).crop(box), 1440)
	x, y = 525, 318  # the place of "coupled"; VTOL stands 28 px higher
	wide, tight = (x - 40, y - 70, x + 40, y + 30), (x - 16, y - 44, x + 16, y - 12)
	assert read(True, wide)[0] is True and read(True, tight)[0] is True
	assert read(False, wide) == (False, None) and read(False, tight) == (False, None)
	assert read(True, (x, y, x + 9, y + 5)) == (False, None)  # smaller than a symbol


def test_vtol_in_a_frame_is_followed_and_goes_off():
	def screen(on, at):
		picture = Image.new("RGB", (2560, 1440))
		picture.paste(hud_picture(on, False), at)
		return picture
	now = [screen(True, (600, 300))]
	looker = scanner.VtolLooker(lambda area: now[0].crop(area))
	looker.area = [0.40, 0.33, 0.48, 0.48]
	look = lambda: looker.look((0, 0, 2560, 1440))
	assert [look(), look()] == [None, "on"]
	now[0] = screen(True, (660, 340))
	assert look() == "on"
	now[0] = screen(False, (660, 340))
	assert [look(), look()] == [None, "off"]


def other_hud(on, at=(1000, 700)):
	"""A HUD that shows VTOL as a word in a box, above another boxed word."""
	picture = Image.new("RGB", (2560, 1440), (20, 24, 30))
	draw = ImageDraw.Draw(picture)
	for row, text in enumerate(("MASS", "H-FUEL")):
		if row or on:
			x, y = at[0], at[1] + row * 30
			draw.rectangle([x, y, x + 56, y + 21], outline=(120, 160, 200), width=2)
			mark = panel_reader.word(text, 13, 1.1, 0.16)
			picture.paste((230, 240, 250), (x + (57 - mark.width) // 2, y + (22 - mark.height) // 2), mark)
	return picture


def part(x1, y1, x2, y2):
	return [x1 / 2560, y1 / 1440, x2 / 2560, y2 / 1440]


def test_a_taught_symbol_is_read():
	learned = hud_reader.learn(other_hud(True), other_hud(False), part(993, 694, 1064, 727))
	symbol = learned["symbol"]
	assert abs(learned["place"][0] * 2560 - 1028) < 2 and abs(learned["place"][1] * 1440 - 710) < 2
	assert symbol["width"] > 2 * (len(symbol["pixels"]) // 2 // symbol["width"])  # wide, not square
	box = (940, 650, 1130, 790)
	for on in (True, False):
		picture = other_hud(on, (1020, 690)).crop(box)
		assert hud_reader.read_frame(picture, 1440, symbol)[0] is on
	assert hud_reader.read_frame(other_hud(True).crop(box), 1440)[0] is False  # untaught


@pytest.mark.parametrize("off, area, problem", [
	(True, (993, 694, 1064, 727), "same"), (False, (300, 300, 340, 340), "faint"), (False, (700, 500, 1300, 900), "large"), (False, (1000, 700, 1006, 706), "small")])
def test_what_cannot_be_learned_is_refused(off, area, problem):
	assert hud_reader.learn(other_hud(True), other_hud(off), part(*area)) == {"problem": problem}


def test_teaching_through_the_server(monkeypatch, tmp_path):
	import src.server as server
	from fastapi.testclient import TestClient
	monkeypatch.setattr(server.config_store, "CONFIG_PATH", tmp_path / "config.json")
	monkeypatch.setattr(server, "scanner", scanner.Scanner(spawn=lambda: None))
	monkeypatch.setattr(server, "lan_enabled", False)
	client = TestClient(server.app)
	files = []
	for on in (True, False):
		buffer = io.BytesIO()
		other_hud(on).save(buffer, "PNG")
		files.append(buffer.getvalue())
	area = ",".join(str(value) for value in part(993, 694, 1064, 727))
	teach = lambda on, off, split=None, area=area: client.post("/api/scan/teach/vtol", params={"area": area, "split": len(on) if split is None else split}, content=on + off)
	assert teach(files[0], files[0]).json() == {"problem": "same"} and not server.scanner.taught
	assert teach(b"no", b"picture").status_code == 400
	assert teach(*files, split=0).status_code == 400 and teach(*files, area="1,2").status_code == 400
	settings = teach(*files).json()["settings"]
	assert settings["taught_symbols"] == ["vtol"] and "pixels" in server.scanner.taught["vtol"]
	left, top, right, bottom = settings["scan_areas"]["vtol"]
	assert left < 1000 / 2560 and right > 1056 / 2560 and top < 700 / 1440 and bottom > 721 / 1440
	assert client.post("/api/scan/try/vtol", content=files[0]).json() == {"found": {"vtol": True}}
	assert client.post("/api/scan/try/vtol", content=files[1]).json() == {"found": {"vtol": False}}
	assert client.post("/api/scan/forget/vtol").json()["taught_symbols"] == []
	assert client.post("/api/scan/try/vtol", content=files[0]).json() == {"found": {"vtol": False}}


def test_vtol_is_followed_quickly_and_searched_in_the_size_it_had():
	tried = []
	looker = scanner.VtolLooker(lambda area: None, lambda image, height, caps: tried.append(len(caps)))
	assert scanner.pause(["vtol"], looker, 0.05) == scanner.PAUSE_S
	looker.size = 0.01
	for _ in range(4):
		looker.look((0, 0, 1920, 1080))
	assert tried == [3, 3, len(scanner.hud_reader.CAPS), 3]
	looker.near = (500, 500, 10)
	assert scanner.pause(["vtol"], looker, 0.05) == scanner.FOLLOW_S
	assert scanner.pause(["vtol"], looker, 0.3) == 0.3  # busy half of the time at most
	assert scanner.pause(["scan", "vtol"], looker, 0.05) == scanner.PAUSE_S
