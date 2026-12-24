"""What the game's own log tells: how long the player has been playing, their ship kills and how their contracts ended.
The game's files are only ever read.

The game writes StarCitizen/<channel>/Game.log; its first line carries the time the game was started (UTC). At the next
start it renames that log into logbackups, whose file time is then when that run ended. Of those copies only first lines
are read; the running game's log is read on as it grows (LogEvents). Every file is closed at once: the game couldn't
rename a log that is held open.
"""
import re
import threading
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import NamedTuple

from src import game_assets

GAP_S = 30 * 60  # a crash or a restart within this time is still the same session, as in BalanceTracker
CHECK_EVERY_S = 60
STAMP = re.compile(rb"<(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?)Z>")


BUILD = re.compile(rb"Build\((\d+)\)")


class Session(NamedTuple):
	start: float  # when the running game was started
	earlier: float = 0  # seconds played before that in the same session
	begin: float | None = None  # when the session's first run was started
	last_end: float | None = None  # when the game ended before this session; None if unknown or another game version


def build_of(log):
	try:
		with open(log, "rb") as handle:
			found = BUILD.search(handle.read(200))
		return found[1] if found else None
	except OSError:
		return None


def started_at(log):
	"""When the game that wrote this log was started (seconds since the epoch), or None."""
	try:
		with open(log, "rb") as handle:
			found = STAMP.match(handle.read(64))
		return datetime.fromisoformat(found[1].decode() + "+00:00").timestamp() if found else None
	except (OSError, ValueError):
		return None


def game_logs(chosen=None):
	"""The Game.log of every installed channel; chosen: the Data.p4k picked by hand, for unusual folders."""
	folders = [Path(item["p4k"]).parent for item in game_assets.find_installs()]
	if chosen:
		folders.append(Path(chosen).parent)
	return [folder / "Game.log" for folder in dict.fromkeys(folders)]


def running_log(logs):
	"""(when it was last written, path) of the log written last, or None. It is the running game's: callers only ask while
	the game is sending."""
	newest = None
	for log in logs:
		try:
			written = log.stat().st_mtime
		except OSError:
			continue
		if newest is None or written > newest[0]:
			newest = (written, log)
	return newest


def session(logs):
	"""The Session going on, or None."""
	newest = running_log(logs)
	start = started_at(newest[1]) if newest else None
	if start is None:
		return None
	earlier, begin, last_end = 0, start, None
	try:
		runs = sorted(((run.stat().st_mtime, run) for run in (newest[1].parent / "logbackups").glob("Game*.log")), reverse=True)
	except OSError:
		runs = []
	for end, run in runs:
		if end > begin:
			continue  # not before this run: a copied file
		if begin - end > GAP_S:
			build = build_of(newest[1])
			last_end = end if build and build == build_of(run) else None
			break
		began = started_at(run)
		if began is None or began > end:
			break
		earlier += end - began
		begin = began
	return Session(start, earlier, begin, last_end)


class PlayTime:
	"""Minutes played this session; looks at the log once a minute, beside the telemetry."""

	def __init__(self, find):
		self.find = find
		self.found = None
		self.checked = None
		self.looking = False
		self.looked = False  # at least once: until then nobody knows whether a session goes on

	def look(self):
		try:
			self.found = session(self.find())
		finally:
			self.looking, self.looked = False, True

	def refresh(self, now_s):
		if not self.looking and (self.checked is None or not 0 <= now_s - self.checked < CHECK_EVERY_S):
			self.checked, self.looking = now_s, True
			threading.Thread(target=self.look, daemon=True).start()

	def minutes(self, now_s):
		self.refresh(now_s)
		if not self.found or now_s < self.found.start:
			return None
		return (now_s - self.found.start + self.found.earlier) / 60


MISSION = rb"([0-9a-f]{8}-[0-9a-f-]{27})"
LINE = re.compile(rb"^<([^>\n]+)Z> \[Notice\] <(AccountLoginCharacterStatus_Character|Vehicle Destroyed|MissionEnded|EndMission|SHUDEvent_OnNotification|[\w:]*CreateMarker)>([^\n]*)", re.M)
PLAYER = re.compile(rb" geid (\d+) .*STATE_CURRENT")
DESTROYED = re.compile(rb"^ Vehicle '[^']*' \[(\d+)\] class '([^']*)' .*reason \[Combat\].* killer '[^']*' \[(\d+)\]")
ENDED = re.compile(rb"mission_id " + MISSION + rb" - mission_state MISSION_STATE_(\w+)")
END = re.compile(rb"MissionId\[" + MISSION + rb"\].* PlayerId\[(\d+)\] CompletionType\[(\w+)\]")
NOTE = re.compile(rb'notification "([^"]*)" \[\d+\] to queue.* MissionId: \[' + MISSION + rb"\], ObjectiveId: \[\]")
MARKER = re.compile(rb"missionId \[" + MISSION + rb"\].* contract \[([^\]]*)\]")
OUTCOMES = {b"COMPLETED": "contract_done", b"FAILED": "contract_failed", b"EXPIRED": "contract_failed", b"ABANDONED": "contract_left",
	b"Complete": "contract_done", b"Fail": "contract_failed", b"Abandon": "contract_left"}
# Contracts on one person: the title names them, and that could be a player. "BountyHuntersGuild" itself also has others.
ON_A_PERSON = re.compile(r"bounty(?!huntersguild)|eliminatespecific|assassin|pvp|player", re.I)


def plain(raw):
	"""Text from the log: the game writes some of it in Windows' older encoding."""
	try:
		return raw.decode("utf-8")
	except UnicodeDecodeError:
		return raw.decode("cp1252", "replace")


def ship_name(vehicle_class):
	"""AEGS_Vanguard_Sentinel_PU_AI_CRIM -> Vanguard Sentinel"""
	name = re.split(r"_(?:PU|AI|Unmanned|NPC)(?:_|$)", vehicle_class)[0]
	return re.sub(r"^[A-Z]{3,4}_(?=.)", "", name).replace("_", " ")


def contract_name(note, contract):
	"""The title in the game's own note "Contract Accepted:  <title> <EM4>[100 Rep]</EM4>: ", in whatever language.
	contract: the game's internal name of it; without it nobody knows whether the title names a player."""
	if not contract:
		return None
	if ON_A_PERSON.search(contract):
		return "Bounty"
	title = re.sub(r"<EM\d>.*?</EM\d>|<[^>]*>", "", (note or "").partition(":")[2])
	return " ".join(title.split()).rstrip(": ")[:120] or None


class LogEvents:
	"""The player's ship kills and ended contracts, read from the running game's log a moment after they happen. Players are
	told apart by the number the game gives them; no name is taken from the log."""
	EVERY_S = 2
	FIND_EVERY_S = 60  # the player may start another channel
	CHUNK = 4 * 1024 * 1024

	def __init__(self, find, since):
		self.find, self.since = find, since  # what happened before since isn't reported
		self.found = deque()  # (t, kind, text)
		self.log = self.searched = self.checked = self.run = None
		self.reader = None
		self.reading = False

	def take(self, now):
		"""What was found since the last call; looks for more beside the telemetry."""
		if not self.reading and (self.checked is None or not 0 <= now - self.checked < self.EVERY_S):
			self.checked, self.reading = now, True
			self.reader = self.reader or ThreadPoolExecutor(1, thread_name_prefix="game-log")
			self.reader.submit(self._look, now)
		found = []
		while self.found:
			found.append(self.found.popleft())
		return [event for event in found if event[0] >= self.since]

	def _look(self, now):
		try:
			self.read(now)
		except OSError:
			pass  # being renamed, for example: tried again
		finally:
			self.reading = False

	def read(self, now):
		"""Read on where the last look ended; a log begun anew from its start."""
		if self.log is None or not 0 <= now - self.searched < self.FIND_EVERY_S:
			newest = running_log(self.find())
			self.log, self.searched = newest and newest[1], now
		start = started_at(self.log) if self.log else None
		if start is None:
			return
		if self.run != (self.log, start) or self.log.stat().st_size < self.at:
			self.run, self.at = (self.log, start), 0
			self.player, self.notes, self.contracts, self.gone = None, {}, {}, set()
		while True:
			with open(self.log, "rb") as handle:
				handle.seek(self.at)
				chunk = handle.read(self.CHUNK)
			whole = chunk.rfind(b"\n") + 1  # the game may be in the middle of a line
			if not whole and len(chunk) == self.CHUNK:
				whole = len(chunk)
			for line in LINE.finditer(chunk, 0, whole):
				self._line(*line.groups())
			self.at += whole
			if len(chunk) < self.CHUNK:
				return

	def _line(self, stamp, kind, text):
		if kind == b"AccountLoginCharacterStatus_Character":
			found = PLAYER.search(text)
			self.player = found[1] if found else self.player
		elif kind == b"Vehicle Destroyed":
			found = DESTROYED.search(text)
			if found and self.player and found[3] == self.player:
				self._add(stamp, found[1], "kill", ship_name(plain(found[2])))
		elif kind == b"MissionEnded":
			found = ENDED.search(text)
			if found:
				self._ended(stamp, found[1], found[2])
		elif kind == b"EndMission":  # has the ones given up; the others come in both
			found = END.search(text)
			if found and found[2] == self.player:
				self._ended(stamp, found[1], found[3])
		elif kind == b"SHUDEvent_OnNotification":
			found = NOTE.search(text)
			if found:
				self.notes.setdefault(found[2], plain(found[1]))  # the first one says it was accepted
		else:
			found = MARKER.search(text)
			if found:
				self.contracts[found[1]] = plain(found[2])

	def _ended(self, stamp, mission, how):
		if how in OUTCOMES:
			self._add(stamp, mission, OUTCOMES[how], contract_name(self.notes.get(mission), self.contracts.get(mission)))

	def _add(self, stamp, key, kind, text):
		if key in self.gone:
			return
		try:
			at = datetime.fromisoformat(stamp.decode() + "+00:00").timestamp()
		except ValueError:
			return
		self.gone.add(key)
		self.found.append((at, kind, text))
