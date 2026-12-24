"""The star map: where the planets, moons, landing zones, stations and gateways are, and where the player is among them.

The positions come from the player's own Data.p4k (only read, never shipped), like the icons: `save` writes them to
star-map.json in the assets folder. The telemetry sends no coordinates, only the names of the places you are at, the
quantum destination and the distance left, so `Whereabouts` keeps the last known place and how far a jump is."""
import io
import json
import re
import xml.etree.ElementTree as ElementTree
import zipfile
from pathlib import Path

from src import game_assets

FILE = "star-map.json"
VERSION = 1  # higher: read the positions again
SYSTEMS = ("stanton", "pyro", "nyx")
# id, the name the game shows, kind, what it belongs to, its record in the game's files. A planet's own distance from the
# star orders the lists. Not here: Nyx II and III (the game says they can't be reached yet), outposts, comm arrays.
PLACES = (
	("stanton", "Stanton", "star", "", "34ff378f-faee-47bb-b5fe-f505e665c5ca"),
	("hurston", "Hurston", "planet", "stanton", "551af60b-7727-4936-acc7-763d25d7a1de"),
	("crusader", "Crusader", "planet", "stanton", "c15033ab-2eb3-4d6d-b882-0cb336e67ed8"),
	("arccorp", "ArcCorp", "planet", "stanton", "35a9f8f5-8f80-4796-83db-7d7362baeb9a"),
	("microtech", "microTech", "planet", "stanton", "5a529db7-1a4e-45b0-bdcb-a5a0c7a7fc57"),
	("aberdeen", "Aberdeen", "moon", "hurston", "f8f07f5b-1c0e-47c9-aa50-46963065bf18"),
	("arial", "Arial", "moon", "hurston", "f3fa9d13-3fdc-41f3-b5e5-25f0b74c0728"),
	("calliope", "Calliope", "moon", "microtech", "3304263b-f133-41f8-85e7-79693e5bb2de"),
	("cellin", "Cellin", "moon", "crusader", "b41a1bc9-5bca-489b-8273-de90f18ec60d"),
	("clio", "Clio", "moon", "microtech", "2a21d86f-ebf0-4052-a134-c414c9998592"),
	("daymar", "Daymar", "moon", "crusader", "e658b2b1-fae7-4945-89b8-b332f235d59b"),
	("euterpe", "Euterpe", "moon", "microtech", "732dedf3-9530-4972-98ab-2fcae64669db"),
	("ita", "Ita", "moon", "hurston", "11368ee6-a2de-4948-a9b0-608ce565f3e3"),
	("lyria", "Lyria", "moon", "arccorp", "452de0e6-e31d-4e2c-b249-1c4244cb713b"),
	("magda", "Magda", "moon", "hurston", "6f22b292-38d6-4429-b504-99b39514a2f8"),
	("wala", "Wala", "moon", "arccorp", "d6f1ccd9-fbfb-4086-9608-8466ef2c1c93"),
	("yela", "Yela", "moon", "crusader", "ee63a520-43df-4e1c-8af7-8b8df06b3dd2"),
	("area18", "Area18", "city", "arccorp", "c6535844-c615-494e-9dc1-c2d0c6e7190a"),
	("lorville", "Lorville", "city", "hurston", "f1759f46-e3c0-4dc1-94bc-c94488b58913"),
	("new-babbage", "New Babbage", "city", "microtech", "122e8057-831d-4517-a23b-0eb8382b90a2"),
	("orison", "Orison", "city", "crusader", "567f92d7-d34c-42fa-b57b-f1939d4c5f5b"),
	("arc-l1", "ARC-L1 Wide Forest Station", "station", "stanton", "59485d8c-7947-4e00-871c-d35f6451aab8"),
	("arc-l2", "ARC-L2 Lively Pathway Station", "station", "stanton", "45b909df-7b0c-40c9-ab83-a7cd7d3a980f"),
	("arc-l3", "ARC-L3 Modern Express Station", "station", "stanton", "3a43118d-b1b7-4822-8fb2-13f7abe6ac8b"),
	("arc-l4", "ARC-L4 Faint Glen Station", "station", "stanton", "2dbccd4e-81de-45fa-a24c-cd32d29a8ec4"),
	("arc-l5", "ARC-L5 Yellow Core Station", "station", "stanton", "137c093d-a3fd-47ce-bd78-94772ce8f46e"),
	("baijini-point", "Baijini Point", "station", "arccorp", "164ca676-83eb-448d-ab0b-1ddde8a9c0bd"),
	("cru-l1", "CRU-L1 Ambitious Dream Station", "station", "stanton", "75e777cf-a055-4bc3-8ca7-602eb38be4f3"),
	("cru-l4", "CRU-L4 Shallow Fields Station", "station", "stanton", "8f23301d-0711-47ec-9efb-76a6d8d1c9e6"),
	("cru-l5", "CRU-L5 Beautiful Glen Station", "station", "stanton", "5905eecd-258a-4046-ad08-90571c41b03c"),
	("everus-harbor", "Everus Harbor", "station", "hurston", "ab29f65e-c792-4b1f-b23d-5810cb0ef416"),
	("grim-hex", "Grim HEX", "station", "yela", "8cda0b9b-22a8-43fe-ac33-df7a1ba9434d"),
	("hur-l1", "HUR-L1 Green Glade Station", "station", "stanton", "689ff011-e2e9-4f6e-b5a3-7cea4bbc86c7"),
	("hur-l2", "HUR-L2 Faithful Dream Station", "station", "stanton", "81e3150a-9c12-4715-85d4-afd6da69b8f0"),
	("hur-l3", "HUR-L3 Thundering Express Station", "station", "stanton", "de5f2d1d-78e5-4273-8028-c06690c03685"),
	("hur-l4", "HUR-L4 Melodic Fields Station", "station", "stanton", "6e99473c-8446-4c5a-81cb-039a53c1960d"),
	("hur-l5", "HUR-L5 High Course Station", "station", "stanton", "8e83f4da-c85d-4f00-b98d-bc734a07c5d4"),
	("mic-l1", "MIC-L1 Shallow Frontier Station", "station", "stanton", "f4b118f8-3102-4a5c-b8ca-ff013c2f674a"),
	("mic-l2", "MIC-L2 Long Forest Station", "station", "stanton", "f602528f-acf3-4564-960c-fc344269a7a9"),
	("mic-l3", "MIC-L3 Endless Odyssey Station", "station", "stanton", "2800c56f-0123-4c31-95d6-bfcf73ba8485"),
	("mic-l4", "MIC-L4 Red Crossroads Station", "station", "stanton", "317b7505-e562-4caf-9691-1516ab639bbf"),
	("mic-l5", "MIC-L5 Modern Icarus Station", "station", "stanton", "54ab7b59-e808-43c4-9e5b-fbfaa03eb3d5"),
	("stanton-nyx-gateway", "Nyx Gateway", "gateway", "stanton", "e1501a68-09e5-472e-93a4-01efcde8c8f8"),
	("port-tressler", "Port Tressler", "station", "microtech", "233238ee-adeb-4405-8045-49fa07370f37"),
	("stanton-pyro-gateway", "Pyro Gateway", "gateway", "stanton", "59b22155-405f-4785-9f73-d2028b46f5c3"),
	("seraphim-station", "Seraphim Station", "station", "crusader", "45d2d370-9fab-4e6b-b84b-e9c913bc316a"),
	("stanton-terra-gateway", "Terra Gateway", "gateway", "stanton", "a3a7fa73-42bd-40ff-958c-e5c0d300ddc8"),
	("wikelo-emporium-dasi-station", "Wikelo Emporium Dasi Station", "station", "stanton", "02069d4a-e37a-474c-9229-691ce013bdc1"),
	("wikelo-emporium-kinga-station", "Wikelo Emporium Kinga Station", "station", "stanton", "67ae7907-1fd9-4e84-a83f-2b7e96b2bf60"),
	("wikelo-emporium-selo-station", "Wikelo Emporium Selo Station", "station", "stanton", "920f7536-09dc-483e-9d87-2557a3425559"),
	("pyro", "Pyro", "star", "", "a14bec87-5801-4440-8ca8-35597487ac9a"),
	("pyro-i", "Pyro I", "planet", "pyro", "bd473b11-e20d-415f-bac3-e9e8099582b2"),
	("monox", "Monox", "planet", "pyro", "ee842006-2374-4fe9-939d-8f02ac8cd4f3"),
	("bloom", "Bloom", "planet", "pyro", "59637d5a-c67a-47eb-96dc-b648298f0023"),
	("pyro-v", "Pyro V", "planet", "pyro", "c8cd0adb-d75e-483e-aa5c-027495c83cdc"),
	("pyro-iv", "Pyro IV", "moon", "pyro-v", "ac826dfb-7142-4a15-bcdd-8e15d337ad1f"),
	("terminus", "Terminus", "planet", "pyro", "8c462714-a82e-4d91-8d13-33b325a8efa5"),
	("adir", "Adir", "moon", "pyro-v", "d8935d2e-1b10-4b50-b188-80e35dd0876a"),
	("fairo", "Fairo", "moon", "pyro-v", "73733370-d920-4056-9326-8c1f8b5a8a04"),
	("fuego", "Fuego", "moon", "pyro-v", "5a680a01-11c3-40f9-a200-42832cf8707a"),
	("ignis", "Ignis", "moon", "pyro-v", "88c11b95-0d17-4d48-ad6f-2bbaad4a472f"),
	("vatra", "Vatra", "moon", "pyro-v", "baccdeb5-1960-487e-beab-d7b51f1871d1"),
	("vuur", "Vuur", "moon", "pyro-v", "b5240b3a-ee0e-4c3f-b93c-f7aaadc81b2e"),
	("checkmate", "Checkmate", "station", "pyro", "07463f54-4ecd-4323-8a28-fb65b8a4ebca"),
	("dudley-daughters", "Dudley & Daughters", "station", "pyro", "a88ae72e-15e9-43da-8a20-c14cc851d2da"),
	("endgame", "Endgame", "station", "pyro", "b6771617-3965-4663-bb53-5f595ab1c761"),
	("gaslight", "Gaslight", "station", "pyro", "beaadc7f-9f3c-4a2d-8dd6-f56d57de1c60"),
	("megumi-refueling", "Megumi Refueling", "station", "pyro", "82a8afd8-cd0a-4f5b-b448-35fa1214684e"),
	("pyro-nyx-gateway", "Nyx Gateway", "gateway", "pyro", "2cc61d92-b7bc-4533-9b97-6a32482a28f1"),
	("orbituary", "Orbituary", "station", "bloom", "28e220ba-ba74-42eb-bae5-382475eba65d"),
	("patch-city", "Patch City", "station", "pyro", "430316d5-f330-4e6c-93b8-823a062689db"),
	("rats-nest", "Rat's Nest", "station", "pyro", "5e241629-e58f-4c15-b938-acc2cc287cd4"),
	("rods-fuel-n-supplies", "Rod's Fuel 'N Supplies", "station", "pyro", "1711f3cc-59ef-4b08-a762-19d8691ae268"),
	("ruin-station", "Ruin Station", "station", "terminus", "1c585a2e-73c4-4bc5-8922-e0b434b8c8ea"),
	("pyro-stanton-gateway", "Stanton Gateway", "gateway", "pyro", "a1b8a311-6465-45dc-873d-e8d06d4372df"),
	("starlight-service-station", "Starlight Service Station", "station", "pyro", "a8b1ec44-6287-4687-9a56-476663db591a"),
	("nyx", "Nyx", "star", "", "77ed5653-bd14-4952-b904-afd79faeef60"),
	("nyx-i", "Nyx I", "planet", "nyx", "2a8a3554-b2f2-489d-a50c-5adff46cbf1b"),
	("levski", "Levski", "city", "nyx", "468d4102-a210-47b5-8bc3-084f791a173c"),
	("peoples-service-station-alpha", "People's Service Station Alpha", "station", "nyx", "8ef8417d-2d3c-4172-8030-63f63b95eed4"),
	("peoples-service-station-delta", "People's Service Station Delta", "station", "nyx", "4939d2da-c098-4d4c-9272-ead91cbb5fa4"),
	("peoples-service-station-lambda", "People's Service Station Lambda", "station", "nyx", "6eb6d82c-637d-4dd6-bf74-d2282983f676"),
	("peoples-service-station-theta", "People's Service Station Theta", "station", "nyx", "1af3f93e-3ef9-442d-9cb6-a633463a24e5"),
	("nyx-pyro-gateway", "Pyro Gateway", "gateway", "nyx", "a66119fa-6d93-4e56-bcd1-c9bd2c50beb7"),
	("nyx-stanton-gateway", "Stanton Gateway", "gateway", "nyx", "6396623a-61bd-4ced-9c8b-77c47753ef8f"),
)
FOLDER = "data\\objectcontainers\\pu\\system\\"
# The files with stations in them; the others hold asteroids and scenery.
WORTH = re.compile(r"\\(stanton\d[a-z]?|pyro\d[a-z]?|nyx1|\w+_l\d|jumppoint_\w+|keeger_segment_social_\w+|glaciemring_segment_levski)\.socpak$")


def _tree(handle, entries, path):
	"""The object tree in a .socpak (a ZIP whose names have backslashes where zipfile expects none), or None."""
	entry = entries.get(path)
	if not entry:
		return None
	wanted = path.rsplit("\\", 1)[1].replace(".socpak", ".xml")
	with zipfile.ZipFile(io.BytesIO(game_assets.read_entry(handle, *entry))) as pack:
		for info in pack.infolist():
			if info.filename.lower().replace("/", "\\") == wanted:
				info.orig_filename = info.filename.replace("/", "\\")
				return ElementTree.fromstring(pack.read(info))
	return None


def _turn(turn, at):
	"""`at` turned by a quaternion (w, x, y, z)."""
	w, x, y, z = turn
	a, b, c = at
	p, q, r = 2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)
	return a + w * p + y * r - z * q, b + w * q + z * p - x * r, c + w * r + x * q - y * p


def _and_then(first, second):
	"""One turn inside another."""
	w, x, y, z = first
	a, b, c, d = second
	return w * a - x * b - y * c - z * d, w * b + x * a + y * d - z * c, w * c - x * d + y * a + z * b, w * d + x * c - y * b + z * a


STILL = (1.0, 0.0, 0.0, 0.0)


def _children(node, at=(0.0, 0.0, 0.0), turn=STILL):
	"""(record, file, position, turn) of everything in a tree. Both count from the object it is in."""
	for child in node:
		here, turned = at, turn
		if child.tag == "Child":
			own = [float(value) for value in (child.get("pos") or "0,0,0").split(",")]
			here = tuple(a + b for a, b in zip(at, _turn(turn, own)))
			turned = _and_then(turn, [float(value) for value in (child.get("rot") or "1,0,0,0").split(",")])
			yield child.get("starMapRecord"), (child.get("name") or "").lower().replace("/", "\\"), here, turned
		# Pyro's star is turned, but its planets aren't turned with it (every known list of positions agrees).
		yield from _children(child, here, turn if here == (0.0, 0.0, 0.0) else turned)


def read(p4k):
	"""{record: (x, y, z)} in metres from the star."""
	wanted, found = {record for *_, record in PLACES}, {}
	with open(p4k, "rb") as handle:
		entries = game_assets.central_directory(handle)
		for system in SYSTEMS:
			tree = _tree(handle, entries, f"{FOLDER}{system}\\{system}system.socpak")
			if tree is None:
				continue
			inside = []
			for record, path, at, turn in _children(tree):
				if record in wanted:
					found.setdefault(record, at)
				if path.startswith(f"{FOLDER}{system}\\") and WORTH.search(path):
					inside.append((path, at, turn))
			for path, at, turn in inside:
				tree = _tree(handle, entries, path)
				for record, _, there, _ in _children(tree, at, turn) if tree is not None else ():
					if record in wanted:
						found.setdefault(record, there)
	return found


def places_at(found):
	"""The places with a position, for the pages. system: the id of its star."""
	parents = {key: parent for key, _, _, parent, _ in PLACES}

	def system(key):
		while parents[key]:
			key = parents[key]
		return key
	return [{"id": key, "name": name, "kind": kind, "parent": parent or None, "system": system(key), "at": [round(value) for value in found[record]]}
		for key, name, kind, parent, record in PLACES if record in found]


def save(p4k, folder):
	places = places_at(read(p4k))
	if not places:
		raise ValueError("No star map in these game files")
	path = Path(folder) / FILE
	part = path.with_suffix(".part")
	part.write_text(json.dumps({"version": VERSION, "places": places}), encoding="utf-8")
	part.replace(path)
	return places


def load(folder):
	"""The saved places, or None when there are none yet or an older version wrote them."""
	try:
		saved = json.loads((Path(folder) / FILE).read_text(encoding="utf-8"))
		return saved["places"] if saved["version"] == VERSION else None
	except (OSError, ValueError, KeyError, TypeError):
		return None


BY_ID = {key: (name, kind, parent) for key, name, kind, parent, _ in PLACES}
KNOWN = {}  # name in small letters -> ids; the gateways' names exist in two systems
for _key, (_name, _kind, _parent) in BY_ID.items():
	KNOWN.setdefault(_name.lower(), []).append(_key)


def system_of(key):
	while BY_ID[key][2]:
		key = BY_ID[key][2]
	return key


def anchor(key):
	"""What stands for a place on the map of its system: a moon, a city or a station at a planet is the planet."""
	while BY_ID[BY_ID[key][2]][2]:
		key = BY_ID[key][2]
	return key


def find(name, system=None):
	"""The id of a place by the name the game shows; "Pyro System" is Pyro. Its own system first."""
	name = (name or "").strip().lower()
	ids = KNOWN.get(name) or KNOWN.get(name.removesuffix(" system")) or []
	near = [key for key in ids if system_of(key) == system]
	return near[0] if near else ids[0] if len(ids) == 1 else None


class Whereabouts:
	"""Where the player is, from what the game tells: a place with a name, a jump between two, or the last known place."""
	ARRIVED = 0.97  # of the way: the game stops counting a little before the end
	KEEP_S = 60
	STOPS = 100

	def __init__(self, path=None):
		self.told = set()
		self.open(path)

	def open(self, path):
		"""path: where the last place is kept for the next start; None: only in memory."""
		self.path, self.saved = path, 0
		self.system = self.place = self.name = self.since = self.jump = None
		self.here = False
		self.stops = []  # [t, id]: the planets, stations and gateways visited, in order
		if not path:
			return
		try:
			kept = json.loads(Path(path).read_text(encoding="utf-8"))
			if kept["system"] in SYSTEMS and (kept["place"] is None or kept["place"] in BY_ID):
				self.system, self.place, self.name, self.since = kept["system"], kept["place"], kept["name"], float(kept["since"])
				self.stops = [[float(t), key] for t, key in kept.get("stops", []) if key in BY_ID and BY_ID[key][2]]
		except (OSError, ValueError, KeyError, TypeError):
			pass  # nothing kept yet

	def update(self, names, quantum, now, playing=True):
		"""names: the game's hierarchy, [(id, name), ...], outermost first; quantum: info["quantum"]."""
		if not playing:
			self.here = False
			return
		if self._travel(quantum, now):
			return
		self._look(names, now)

	def _look(self, names, now):
		system = next((key for _, name in names if (key := find(name)) in SYSTEMS), None)
		place = next((key for _, name in reversed(names) if (key := find(name, system)) and key not in SYSTEMS), None)
		if system and system != self.system:
			self.system, self.place, self.name, self.jump, self.since = system, None, None, None, now
		before = self.place, self.here
		self.here = bool(place)
		if place:
			self.system, self.place, self.name, self.since, self.jump = system_of(place), place, names[-1][1], now, None
			self._stop(now)
			for record, name in names:
				if not find(name, system) and record not in self.told and len(self.told) < 200:
					self.told.add(record)
					print(f"Star map: no place of its own for {name!r} ({record})")
		self._keep(now, before != (self.place, self.here))

	def _travel(self, quantum, now):
		"""True while a jump goes on."""
		jump = self.jump
		if not quantum or quantum["state"] != "traveling":
			if jump and jump["on"]:
				jump["on"] = False
				if quantum and jump["done"] >= self.ARRIVED:
					if jump["to"]:
						self.system, self.place, self.name = system_of(jump["to"]), jump["to"], BY_ID[jump["to"]][0]
					self.jump, self.since = None, now
					self._stop(now)
					self._keep(now, True)
			return False
		left, name = quantum["remaining_m"], quantum["destination"]
		going_on = jump and (jump["on"] or left is not None and jump["left"] is not None and left <= jump["left"] and name in (None, jump["name"]))
		if not going_on:
			# From where an interrupted jump ended, nothing is known.
			jump = self.jump = {"from": None if jump else self.place, "to": None, "name": None, "left": None, "whole": None, "done": 0.0, "eta_s": None}
		jump["on"], self.here = True, False
		if name and name != jump["name"]:
			jump["name"], jump["to"] = name, find(name, self.system)
		if left is not None:
			jump["left"], jump["whole"] = left, max(left, jump["whole"] or 0)
			jump["done"] = 1 - left / jump["whole"] if jump["whole"] else 0.0
		jump["eta_s"] = quantum["eta_seconds"]
		return True

	def _stop(self, now):
		if self.place and (not self.stops or self.stops[-1][1] != anchor(self.place)):
			self.stops = [*self.stops, [round(now), anchor(self.place)]][-self.STOPS:]

	def _keep(self, now, changed):
		if not self.path or not self.system or not (changed or self.here and not 0 <= now - self.saved < self.KEEP_S):
			return
		self.saved = now
		try:
			Path(self.path).write_text(json.dumps({"system": self.system, "place": self.place, "name": self.name, "since": round(self.since or now), "stops": self.stops}), encoding="utf-8")
		except OSError as error:
			print(f"Star map: the last place wasn't kept: {error}")

	def news(self):
		"""For every message to the pages. here: the game says so now; otherwise `since` is when it last did."""
		jump = self.jump and {**{key: self.jump[key] for key in ("from", "to", "name", "left", "eta_s", "on")}, "done": round(self.jump["done"], 4)}
		return {"system": self.system, "place": self.place, "name": self.name, "here": self.here, "since": None if self.since is None else round(self.since), "jump": jump}


def route(stops, since):
	"""The stops since then in order, one list per stretch within a system."""
	stretches = []
	for t, key in stops:
		if t < since:
			continue
		if stretches and system_of(stretches[-1][-1]) == system_of(key):
			stretches[-1].append(key)
		else:
			stretches.append([key])
	return stretches
