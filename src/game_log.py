"""How long the player has been playing, from the game's own log. The game's files are only ever read.

The game writes StarCitizen/<channel>/Game.log; its first line carries the time the game was started (UTC). At the next
start it renames that log into logbackups, whose file time is then when that run ended. Only first lines are read, and
the file is closed at once: the game couldn't rename a log that is held open.
"""
import re
import threading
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


def session(logs):
	"""The Session going on, or None. The log written
	last is the running game's: the caller only asks while the game is sending."""
	newest = None
	for log in logs:
		try:
			written = log.stat().st_mtime
		except OSError:
			continue
		if newest is None or written > newest[0]:
			newest = (written, log)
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
