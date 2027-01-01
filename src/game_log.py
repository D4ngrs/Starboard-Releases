"""What the game's own log tells: how long the player has been playing, the ships destroyed, how their contracts
ended and the blueprints received.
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
LINE = re.compile(rb"^<([^>\n]+)Z> \[Notice\] <(AccountLoginCharacterStatus_Character|Vehicle Destroyed|MissionEnded|EndMission|CPartyMarkerComponent RWES|CEntity::OnOwnerRemoved - [\w ]+|SHUDEvent_OnNotification|[\w:]*CreateMarker)>([^\n]*)", re.M)
PLAYER = re.compile(rb" geid (\d+) - accountId (\d+) .*STATE_CURRENT")
DESTROYED = re.compile(rb"^ Vehicle '[^']*' \[(\d+)\] class '([^']*)' \(owner \w+ \[(\d+)\].*reason \[(\w+)\].* killer '([^']*)' \[(\d+)\]")
NAMED = re.compile(rb"id = (\d+) name = ([^\s\[]+)")
PARTY = re.compile(rb"TrackedEntityId: (\d+)")
NPC = re.compile(rb"AIModule_|PU_")  # how the names of all others than players begin
ENDED = re.compile(rb"mission_id " + MISSION + rb" - mission_state MISSION_STATE_(\w+)")
END = re.compile(rb"MissionId\[" + MISSION + rb"\].* PlayerId\[(\d+)\] CompletionType\[(\w+)\]")
NOTE = re.compile(rb'notification "([^"]*)" \[\d+\] to queue.* MissionId: \[' + MISSION + rb"\], ObjectiveId: \[\]")
MARKER = re.compile(rb"missionId \[" + MISSION + rb"\].* contract \[([^\]]*)\]")
BLUEPRINT = re.compile(rb'notification "Received Blueprint: (.*): " \[\d+\] to queue')  # the game's English text
ENVIRONMENT = re.compile(rb"\[Trace\] Environment: +(\w+)")  # PUB: the live game
GIVEN_S = 5  # a contract's blueprints come this soon after its end; the log doesn't connect them otherwise (112 compared)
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


def moment(stamp):
	try:
		return datetime.fromisoformat(stamp.decode() + "+00:00").timestamp()
	except ValueError:
		return None


def ship_name(vehicle_class):
	"""AEGS_Vanguard_Sentinel_PU_AI_CRIM -> Vanguard Sentinel"""
	name = re.split(r"_(?:PU|AI|Unmanned|NPC)(?:_|$)", vehicle_class)[0]
	name = re.sub(r"^[A-Z]{3,4}_(?=.)", "", name).replace("_", " ")
	return name[:1].upper() + name[1:]  # ORIG_m80 -> M80


def contract_name(note, contract):
	"""The title in the game's own note "Contract Accepted:  <title> <EM4>[100 Rep]</EM4>: ", in whatever language.
	contract: the game's internal name of it; without it nobody knows whether the title names a player."""
	if not contract:
		return None
	if ON_A_PERSON.search(contract):
		return "Bounty"
	title = re.sub(r"<EM\d>.*?</EM\d>|<[^>]*>", "", (note or "").partition(":")[2])
	return " ".join(title.split()).rstrip(": ")[:120] or None


def attacker(name, number):
	"""Who shot a ship down, from how the log writes them. Players always stand there with their name; everything else has
	its number at the end of the name. A number without a name was the security network (2026-12-31, two logs compared)."""
	if number == b"0":
		return "shot"
	if name == b"none":
		return "npc_likely"
	if name.endswith(b"_" + number):
		return "npc" if NPC.match(name) else "shot"  # else the name of a ship: nobody knows whose
	return "player"


def destruction(player, owner, reason, killer, killer_id):
	"""(kind, how) of a destroyed ship. The game writes one line for every ship destroyed near the player, with the one it
	credits. how: "player", "npc", "npc_likely" or "shot" (who shot it down, if known), "owner" (its own owner), "crash",
	"self" (self-destruct), or None."""
	mine, by_me = owner == player, killer_id == player
	shot = reason in (b"Combat", b"ShipItemCritical")
	if by_me and not mine and shot:
		return "kill", None
	if by_me and not mine and reason == b"SelfDestruct":
		return "kill_likely", "self"  # someone gave up a ship, and the game credits the player with it
	how = {b"Collision": "crash", b"SelfDestruct": "self"}.get(reason)
	if shot:
		how = "owner" if killer_id == owner != b"0" else attacker(killer, killer_id)
	return "ship_lost" if mine else "wreck", how


class LogEvents:
	"""The ships destroyed (by the player, their own, and others near them), the player's ended contracts and blueprints,
	read from the running game's log a moment after they happen. Players are told apart by the number the game gives them.
	Their names are only used for destroyed ships, and only known when the log has them somewhere: names, by number."""
	EVERY_S = 2
	FIND_EVERY_S = 60  # the player may start another channel
	CHUNK = 4 * 1024 * 1024

	def __init__(self, find, since, names=None):
		self.find, self.since = find, since  # what happened before since isn't reported
		self.names = {} if names is None else names
		self.found = deque()  # (t, kind, text, about)
		self.blueprints = deque()  # those of the live game, for the list: (t, name, contract, character, account)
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
			self.player, self.notes, self.contracts, self.gone, self.party = None, {}, {}, set(), set()
			self.account = self.environment = None
			self.done = {}  # contracts completed: when
		while True:
			with open(self.log, "rb") as handle:
				handle.seek(self.at)
				chunk = handle.read(self.CHUNK)
			whole = chunk.rfind(b"\n") + 1  # the game may be in the middle of a line
			if not whole and len(chunk) == self.CHUNK:
				whole = len(chunk)
			if not self.environment and (found := ENVIRONMENT.search(chunk, 0, whole)):
				self.environment = found[1]
			for line in LINE.finditer(chunk, 0, whole):
				self._line(*line.groups())
			self.at += whole
			if len(chunk) < self.CHUNK:
				return

	def _line(self, stamp, kind, text):
		if kind == b"AccountLoginCharacterStatus_Character":
			found = PLAYER.search(text)
			self.player, self.account = found.groups() if found else (self.player, self.account)
		elif kind == b"Vehicle Destroyed":
			found = DESTROYED.search(text)
			if found and self.player:
				kind, how = destruction(self.player, *found.groups()[2:])
				self._add(stamp, found[1], kind, ship_name(plain(found[2])), self._about(how, *found.groups()[2:]))
		elif kind == b"CPartyMarkerComponent RWES":
			found = PARTY.search(text)
			if found:
				self.party.add(found[1])
		elif kind.startswith(b"CEntity::"):
			for number, name in NAMED.findall(text):
				if not name.endswith(b"_" + number):
					self.names[number] = plain(name)
		elif kind == b"MissionEnded":
			found = ENDED.search(text)
			if found:
				self._ended(stamp, found[1], found[2])
		elif kind == b"EndMission":  # has the ones given up; the others come in both
			found = END.search(text)
			if found and found[2] == self.player:
				self._ended(stamp, found[1], found[3])
		elif kind == b"SHUDEvent_OnNotification":
			found = BLUEPRINT.search(text)
			if found:
				return self._received(stamp, plain(found[1]).strip())
			found = NOTE.search(text)
			if found:
				self.notes.setdefault(found[2], plain(found[1]))  # the first one says it was accepted
		else:
			found = MARKER.search(text)
			if found:
				self.contracts[found[1]] = plain(found[2])

	def _about(self, how, owner, reason, killer, killer_id):
		"""What to say about a destroyed ship: how, and as far as known whose it was and who destroyed it (names), and whether
		they were in the player's party. The player's own part is in the event's kind."""
		if attacker(killer, killer_id) == "player":
			self.names[killer_id] = plain(killer)
			by = killer_id if killer_id not in (owner, self.player) else None
		else:
			by = None
		owner = owner if owner not in (b"0", self.player) else None
		about = {"how": how, "owner": self.names.get(owner), "owner_party": owner in self.party, "by": self.names.get(by), "by_party": by in self.party}
		return {key: value for key, value in about.items() if value}

	def _received(self, stamp, name):
		"""A blueprint; about: which contract gave it, by the time between them, if only one can have."""
		at = moment(stamp)
		if at is None:
			return
		near = [mission for mission, t in self.done.items() if -1 <= at - t <= GIVEN_S]
		about = {}
		if len(near) == 1:
			about = {"ended": self.done[near[0]], "contract": contract_name(self.notes.get(near[0]), self.contracts.get(near[0]))}
		self._add(stamp, (stamp, name), "blueprint", name, {key: value for key, value in about.items() if value} or None)
		if self.environment == b"PUB" and self.player:
			self.blueprints.append((at, name, about.get("contract"), self.player.decode(), self.account.decode()))

	def _ended(self, stamp, mission, how):
		if OUTCOMES.get(how) == "contract_done" and mission not in self.done and (at := moment(stamp)):
			self.done[mission] = at
		if how in OUTCOMES:
			self._add(stamp, mission, OUTCOMES[how], contract_name(self.notes.get(mission), self.contracts.get(mission)))

	def _add(self, stamp, key, kind, text, about=None):
		if key in self.gone:
			return
		at = moment(stamp)
		if at is None:
			return
		self.gone.add(key)
		self.found.append((at, kind, text, about))


DESTRUCTIONS = ("kill", "kill_likely", "ship_lost", "wreck")
FILLED = (*DESTRUCTIONS, "blueprint")  # what the older logs add to saved sessions


def runs_of(logs, start):
	"""Every run's log last written at `start` or later, also the older copies."""
	runs = []
	for log in dict.fromkeys(log.resolve() for log in logs):  # several channels can be links to one folder
		for run in (*(log.parent / "logbackups").glob("Game*.log"), log):
			try:
				if run.stat().st_mtime >= start:
					runs.append(run)
			except OSError:
				continue
	return runs


def earlier_events(logs, start, end, names, sessions):
	"""The destroyed ships and blueprints between two moments from the logs that are still there: (t, kind, text,
	about). names: known ones by the players' numbers; gets those that these logs have. sessions: the saved ones, [(began, ended)]; only logs from their time are read."""
	runs = []
	for run in runs_of(logs, start):
		try:
			written, begun = run.stat().st_mtime, started_at(run) or end
		except OSError:
			continue
		if begun < end and any(began <= written and ended >= begun for began, ended in sessions):
			runs.append(run)
	found = []
	for keep in (False, True):  # a name can come after the ship: first all names
		for run in runs:
			reader = LogEvents(lambda run=run: [run], start, names)
			try:
				reader.read(0)
			except OSError:
				continue
			if keep:
				found += [event for event in reader.found if event[1] in FILLED and start <= event[0] < end]
	return sorted(found, key=lambda event: event[0])
