"""Screen reading: what the game's HUD shows but its telemetry doesn't send: the scan signature, the
mining HUD's SCAN RESULTS panel and the VTOL symbol.

Two halves. The worker is a program of its own (`python src/scanner.py`, installed: `starboard-backend.exe scan`) with
a low priority, so comparing pictures never slows the server or the overlay down: it looks at the game's picture while
the game is in front, and writes one line of JSON per look. The server's half (Scanner) starts it only while it is
needed, and keeps the last reading for a while. Pictures stay in the worker's memory.
"""
import io
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
	sys.path.insert(0, str(ROOT))

from src import hud_reader, overlay_gate, panel_reader, screen_grab, screen_reader, signatures  # noqa: E402

PAGES = {"mining", "scanning"}  # the info pages of the seat modes that show the marker
PAUSE_S = 0.4  # between two looks
FOLLOW_S = 0.1  # while only VTOL is read, and the HUD was just found: a look is short then
KEEP_S = 20  # the marker fades from the HUD soon after a ping: its reading stays a little longer
LINGER_S = 10  # the worker outlives a short change of the seat mode


def known(number):
	return bool(signatures.identify(number))


class Confirm:
	"""A number counts once two looks in a row that read one agree. A look without a number in between is fine."""

	def __init__(self):
		self.last = None

	def update(self, number):
		if number is None:
			return None
		agreed, self.last = number == self.last, number
		return number if agreed else None


def part_of(rect, area):
	"""A part of the game's picture (fractions) in screen px."""
	left, top, right, bottom = rect
	width, height = right - left, bottom - top
	return left + int(width * area[0]), top + int(height * area[1]), left + int(width * area[2]), top + int(height * area[3])


def inside(box, area):
	"""The box cut to the area, or None when nothing is left."""
	box = max(area[0], int(box[0])), max(area[1], int(box[1])), min(area[2], int(box[2])), min(area[3], int(box[3]))
	return box if box[2] - box[0] > 20 and box[3] - box[1] > 20 else None


def wider(caps):
	"""More text sizes for an area the user drew: it is small, and its text may have an unusual size."""
	step = caps[1] / caps[0]
	return [caps[0] / step ** n for n in range(4, 0, -1)] + list(caps) + [caps[-1] * step ** n for n in range(1, 5)]


class Looker:
	"""Finds the marker in the game's picture: first where it was, then everywhere, or in the area the user drew."""

	def __init__(self, grab, read=screen_reader.read_signature):
		self.grab, self.read, self.near, self.confirm, self.area = grab, read, None, Confirm(), None
		self.style, self.looks = None, 0
		self.open = False  # a number was read that the next look has to confirm: no time to lose

	def look(self, rect):
		"""rect: the game's picture on the screen (left, top, right, bottom). -> a confirmed number or None"""
		area, found = part_of(rect, self.area or screen_reader.SEARCH), None
		if self.near:
			x, y, size = self.near
			close = inside((x - size * 6, y - size * 5, x + size * 13, y + size * 6), area)
			found = close and (self._read(close, before=(size, self.style)) or self._read(close))
		if not found:
			# The middle in every look, the rest in every second one.
			self.looks += 1
			if not self.area:
				found = self._read(part_of(rect, screen_reader.MIDDLE))
			if not found and (self.area or self.looks % 2 == 0):
				found = self._read(area)
		self.near = found[1] if found else None
		number = self.confirm.update(found[0] if found else None)
		self.open = bool(found) and number is None
		return number

	def _read(self, area, **before):
		found = self.read(self.grab(area), known, **before)
		if not found:
			return None
		self.style = found[3]
		return found[0], (area[0] + found[2][0], area[1] + found[2][1], found[2][2])


class VtolLooker:
	"""Reads whether the HUD shows the VTOL symbol."""

	def __init__(self, grab, read=hud_reader.read_vtol, read_frame=hud_reader.read_frame):
		self.grab, self.read, self.read_frame, self.near, self.last, self.area = grab, read, read_frame, None, None, None
		self.spot = None  # where the symbol was in the user's frame
		self.taught = None  # the symbol as the user taught it
		self.size, self.misses = None, 0  # the HUD's text size when it was seen last, as a part of the picture's height

	def look(self, rect):
		"""-> "on" or "off" after two equal looks, or None"""
		seen = None
		if self.area:
			seen = self._look_in_frame(part_of(rect, self.area), rect[3] - rect[1])
			if seen:
				return self._agree(True)
		# A frame was drawn for one ship: in another the symbol may stand elsewhere, so the search by itself has a say too.
		found = self._look_by_itself(rect)
		if found and (found[0] or not self.area):
			seen = found[0]
		return self._agree(seen)

	def _look_by_itself(self, rect):
		height, area, found = rect[3] - rect[1], part_of(rect, hud_reader.AREA), None
		for _ in range(2):
			if not self.near:
				break
			x, y, cap = self.near
			close = inside((x - cap * 5, y - cap * 17, x + cap * 11, y + cap * 6), area)
			found = self._read(close, height, [cap / height * k for k in (0.95, 1, 1.05)]) if close else None
			if not found or max(abs(self.near[0] - x), abs(self.near[1] - y)) < cap * 2:
				break  # else the HUD moved so far that the symbol may be cut off: again, around the new place
		if not found:
			# It nearly always comes back in the size it had: only every third search tries them all, which takes much longer.
			known = self.size and self.misses % 3 != 2
			found = self._read(area, height, [self.size * k for k in (0.95, 1, 1.05)] if known else hud_reader.CAPS)
		self.misses = 0 if found else self.misses + 1
		if not found:
			self.near = None
		return found

	def _look_in_frame(self, area, height):
		if self.spot:
			x, y, size = self.spot
			close = inside((x - size * 2, y - size * 2, x + size * 2, y + size * 2), area)
			if close and self._frame(close, height, size):
				return True
		return self._frame(area, height)  # it may have moved: only the whole frame says off

	def _frame(self, area, height, size=None):
		seen, place = self.read_frame(self.grab(area), height, self.taught, size)
		self.spot = (area[0] + place[0], area[1] + place[1], place[2]) if place else None
		return seen

	def _agree(self, seen):
		if seen is None:
			return None
		state = "on" if seen else "off"
		agreed, self.last = state == self.last, state
		return state if agreed else None

	def _read(self, area, height, caps):
		found = self.read(self.grab(area), height, caps)
		if found:
			self.near = (area[0] + found[1].x, area[1] + found[1].y, found[1].cap)
			self.size = found[1].cap / height
		return found


ROCK_AREA = (0.4, 0.15, 0.97, 0.9)  # where the SCAN RESULTS panel can be, as parts of the game's picture
ROCK_VALUES = ("name", "mass", "resistance", "instability")


class ConfirmRock:
	"""Each value counts once two readings in a row agree. Any other value is another rock: nothing of the last one may
	stay beside it, also when its mass can't be read (user, 2026-12-23: the right resistance with a wrong instability)."""

	def __init__(self):
		self.last, self.sure = {}, {}

	def update(self, rock):
		"""rock: a reading (None for a value that wasn't sure). -> the confirmed values, or None without any"""
		if rock["mass"] and rock["mass"] != self.last.get("mass", rock["mass"]):
			self.last, self.sure = {}, {}
		for key in ROCK_VALUES:
			if rock[key] is not None:
				if self.last.get(key) == rock[key]:
					if self.sure.get(key, rock[key]) != rock[key]:
						self.sure = {other: value for other, value in self.sure.items() if rock[other] == value}
						self.last = {other: rock[other] for other in ROCK_VALUES if rock[other] is not None}
					self.sure[key] = rock[key]
				self.last[key] = rock[key]
		return {key: self.sure.get(key) for key in ROCK_VALUES} if self.sure else None


class RockLooker:
	"""Finds and reads the SCAN RESULTS panel: first where it was, then in the whole area."""

	def __init__(self, grab, read=panel_reader.read_panel):
		self.grab, self.read, self.near, self.size, self.confirm, self.area = grab, read, None, None, ConfirmRock(), None
		self.misses, self.open = 0, False  # open: something was read that needs a second look

	def look(self, rect):
		self.open = False
		height, area, found = rect[3] - rect[1], part_of(rect, self.area or ROCK_AREA), None
		if self.near:
			x, y, low, cap = self.near
			close = inside((x - cap * 5, y - cap * 6, x + cap * 28, low + cap * 6), part_of(rect, self.area or (0, 0, 1, 1)))
			found = self._read(close, height, [cap / height * k for k in (0.95, 1, 1.05)]) if close else None
		if not found:
			found = self._read(area, height, wider(panel_reader.CAPS) if self.area else panel_reader.CAPS)
		if not found:
			self.near = None
			self.misses += 1
			if self.misses == 2:
				self.confirm = ConfirmRock()  # the next panel may be another rock's
			return None
		self.misses = 0
		self.size = found["size"] if found["mass"] else None  # a size that didn't read well is tried again
		rock = self.confirm.update(found)
		self.open = any(found[key] is not None and (not rock or rock[key] != found[key]) for key in ROCK_VALUES)
		return rock

	def _read(self, area, height, caps):
		found = self.read(self.grab(area), height, self.size, caps)
		if found:
			first, _, last = found["labels"]
			self.near = (area[0] + first.x, area[1] + first.y, area[1] + last.y, first.cap)
		return found


def game_rect():
	"""The game's picture on the screen while nothing covers it, else None. It needn't be the active window: a click on
	Starboard on a second monitor takes the focus away from it."""
	window = overlay_gate.foreground_window()
	in_front = window and overlay_gate.is_game_process(overlay_gate.image_name(overlay_gate.window_pid(window)))
	if not in_front:
		window = overlay_gate.find_window()
		if not window or overlay_gate.is_minimized(window):
			return None
	rect = overlay_gate.client_rect_on_screen(window)
	if not rect or rect[2] - rect[0] < 800 or rect[3] - rect[1] < 600:
		return None
	return rect if in_front or overlay_gate.uncovered(window, rect) else None


def orders(state, lines):
	"""The server's orders, one line of JSON each: what to look for ("jobs"), the areas the user drew and the symbols they taught."""
	for line in lines:
		try:
			state.update(json.loads(line))
		except ValueError:
			continue
	state["over"] = True  # the server is gone


def look_for(jobs, areas, rect, lookers, taught={}):
	"""One look for everything ordered. -> the line for the server"""
	marker, rocks, vtol = lookers
	marker.area, rocks.area, vtol.area = areas.get("signature"), areas.get("rock"), areas.get("vtol")
	vtol.taught = taught.get("vtol")
	line = {}
	if "rock" in jobs:
		line["rock"] = rocks.look(rect)
		line["panel"] = bool(rocks.near)
	if "signature" in jobs:
		line["signature"] = marker.look(rect)
	if "vtol" in jobs:
		line["vtol"] = vtol.look(rect)
	return line


def pause(jobs, vtol, took, marker=None, rocks=None):
	"""Seconds until the next look: busy half of the time at most, but the player waits for a signature."""
	if marker and marker.open or rocks and rocks.open:
		return FOLLOW_S
	if "signature" in jobs:
		return max(PAUSE_S, min(took, 1.5))
	return max(FOLLOW_S if jobs == ["vtol"] and (vtol.near or vtol.spot) else PAUSE_S, took)


class RockHelper:
	"""A second worker for the rock panel alone: its search takes seconds, and the signature shouldn't wait for it."""

	def __init__(self, say, start=None):
		self.say, self.start, self.process, self.told, self.panel = say, start or spawn, None, None, False

	def want(self, state):
		wanted = "scan" in state["jobs"]
		if not wanted:
			self.stop()
			return
		if not self.process or self.process.poll() is not None:
			self.process, self.told, self.panel = self.start(), None, False
			threading.Thread(target=self._listen, args=(self.process,), daemon=True).start()
		order = json.dumps({"jobs": ["rock"], "areas": state["areas"]})
		if order != self.told:
			self.process.stdin.write(order + "\n")
			self.process.stdin.flush()
			self.told = order

	def _listen(self, process):
		for line in process.stdout:
			try:
				found = json.loads(line)
			except ValueError:
				continue
			if process is self.process:
				self.panel = bool(found.get("panel"))
				if found.get("rock"):
					self.say({"rock": found["rock"]})

	def stop(self):
		process, self.process, self.panel = self.process, None, False
		if process and process.poll() is None:
			process.terminate()


def own_jobs(jobs, panel):
	"""What this worker looks for itself, with the rock left to the helper. While the rock's panel shows, it alone matters."""
	return [job for job in ("rock", "signature", "vtol") if job in jobs or job == "signature" and "scan" in jobs and not panel]


def work():
	"""The worker. Ends by itself when the server is gone; so does its helper, whose orders come from here."""
	overlay_gate.enable_dpi_awareness()
	overlay_gate.lower_priority()
	lookers = Looker(screen_grab.grab), RockLooker(screen_grab.grab), VtolLooker(screen_grab.grab)
	state = {"jobs": [], "areas": {}, "taught": {}, "over": False}
	threading.Thread(target=orders, args=(state, sys.stdin), daemon=True).start()
	speaking = threading.Lock()

	def say(line):
		with speaking:
			print(json.dumps(line), flush=True)
	helper = RockHelper(say)
	try:
		while not state["over"]:
			rect, line, began = game_rect(), {}, time.monotonic()
			try:
				helper.want(state)
			except OSError as error:
				line["error"] = str(error)
			jobs = own_jobs(state["jobs"], helper.panel)
			if rect and jobs:
				try:
					line.update(look_for(jobs, state["areas"], rect, lookers, state["taught"]))
				except OSError as error:  # no picture, as on the lock screen
					line["error"] = str(error)
			try:
				say(line)
			except OSError:
				return
			time.sleep(pause(jobs, lookers[2], time.monotonic() - began, *lookers[:2]) if rect else 1)
	finally:
		helper.stop()


PARTS = ("signature", "rock", "vtol")  # what can be read, and have an area of its own


def try_picture(image, part, area=None, taught=None):
	"""What a look at one picture of the game reads: for trying an area out. Nothing is confirmed by a second look."""
	rect = (0, 0, *image.size)
	if part == "signature":
		found = screen_reader.read_signature(image.crop(part_of(rect, area or screen_reader.SEARCH)), known)
		return found and {"signature": found[0], "matches": signatures.identify(found[0])}
	if part == "rock":
		found = panel_reader.read_panel(image.crop(part_of(rect, area or ROCK_AREA)), image.height, None, wider(panel_reader.CAPS) if area else panel_reader.CAPS)
		return found and {key: found[key] for key in ROCK_VALUES}
	seen = hud_reader.read_frame(image.crop(part_of(rect, area)), image.height, taught)[0] if area else None
	found = None if seen else hud_reader.read_vtol(image.crop(part_of(rect, hud_reader.AREA)), image.height)
	if area:
		return {"vtol": True if found and found[0] else seen}
	return found and {"vtol": found[0]}


def try_work(order):
	"""Pictures from stdin, the answer as JSON on stdout. order: {"part", "area"}, with "taught" to try one picture out, or
	with "split" (the first one's length) to learn a symbol from two."""
	from PIL import Image
	overlay_gate.lower_priority()
	order = json.loads(order)
	data = sys.stdin.buffer.read()

	def picture(part):
		return Image.open(io.BytesIO(part)).convert("RGB")
	if "split" in order:
		answer = hud_reader.learn(picture(data[:order["split"]]), picture(data[order["split"]:]), order["area"])
	else:
		answer = try_picture(picture(data), order["part"], order["area"], order["taught"])
	print(json.dumps(answer))


def main(args):
	if args:
		try_work(args[0])
	else:
		work()


def try_out(picture, part, area, taught=None):
	"""What a look at this picture reads. Raises ValueError for no picture."""
	return _ask(picture, {"part": part, "area": area, "taught": taught})


def teach(on, off, area):
	"""hud_reader.learn() for two pictures (bytes). Raises ValueError for no picture."""
	return _ask(on + off, {"area": area, "split": len(on)})


def _ask(data, order):
	"""The server's side of try_work(): in a process of its own, so telemetry goes on."""
	flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
	done = subprocess.run([*command(), json.dumps(order)], input=data, capture_output=True, timeout=60, creationflags=flags)
	if done.returncode:
		raise ValueError("Not a picture")
	return json.loads(done.stdout)


def command():
	return [sys.executable, "scan"] if getattr(sys, "frozen", False) else [sys.executable, str(Path(__file__).resolve())]


def spawn():
	flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
	return subprocess.Popen(command(), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, creationflags=flags)


class Scanner:
	"""The server's half: runs the worker while wanted, and knows the last signature, read or typed in."""

	def __init__(self, spawn=spawn, clock=time.monotonic):
		self.spawn, self.clock = spawn, clock
		self.process, self.started, self.wanted_at = None, None, None
		self.signature, self.read_at, self.typed = None, None, False
		self.rock, self.rock_at = None, None
		self.vtol, self.ship = None, None
		self.areas, self.taught, self.told = {}, {}, None

	def want(self, jobs, ship=None):
		"""Called with every telemetry frame. jobs: what to look for, "scan" (marker and rock) and "vtol"."""
		now = self.clock()
		if ship != self.ship:
			self.ship, self.vtol = ship, None
		if jobs:
			self.wanted_at = now
			alive = self.process and self.process.poll() is None
			if not alive:
				if self.started is not None and now - self.started <= 5:
					return
				self.started, self.told = now, None
				try:
					self.process = self.spawn()
				except OSError as error:
					print(f"Screen reading didn't start: {error}")
					self.process = None
					return
				threading.Thread(target=self._listen, args=(self.process,), daemon=True).start()
			self._tell(sorted(jobs))
		elif self.process and now - self.wanted_at > LINGER_S:
			self.stop()

	def _tell(self, jobs):
		order = json.dumps({"jobs": jobs, "areas": self.areas, "taught": self.taught})
		if order == self.told:
			return
		try:
			self.process.stdin.write(order + "\n")
			self.process.stdin.flush()
			self.told = order
		except (OSError, ValueError):
			pass  # it just ended: the next frame starts another one

	def _listen(self, process):
		for line in process.stdout:
			try:
				found = json.loads(line)
				number, rock = found.get("signature"), found.get("rock")
			except (ValueError, AttributeError):
				continue
			if process is not self.process:
				continue
			if number:
				self.set(number)
			if rock:
				self.rock, self.rock_at = rock, self.clock()
			if found.get("vtol"):
				self.vtol = found["vtol"]

	def set(self, number, typed=False):
		self.signature, self.read_at, self.typed = number, self.clock(), typed

	def stop(self):
		process, self.process = self.process, None
		if process and process.poll() is None:
			process.terminate()

	def info(self):
		"""{"signature", "matches", "typed"} or None. A typed number stays until another one is read or it is cleared."""
		if self.signature is None or not self.typed and self.clock() - self.read_at > KEEP_S:
			return None
		return scan_info(self.signature, self.typed)

	def rock_info(self):
		"""{"name", "mass", "resistance", "instability"}, each None when it wasn't sure, or None without a rock."""
		return self.rock if self.rock and self.clock() - self.rock_at <= KEEP_S else None


	def vtol_state(self):
		""""on", "off" or None: not read in this ship yet. It stays while the HUD can't be seen, as in third person."""
		return self.vtol


def scan_info(signature, typed=False):
	return {"signature": signature, "matches": signatures.identify(signature), "typed": typed}


if __name__ == "__main__":
	main(sys.argv[1:])
