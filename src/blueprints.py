"""The blueprints the player received, from the game's logs: also the old copies, so also from before Starboard was there.

Kept in blueprints.json in the data folder, apart from the history: a blueprint stays the player's when a session is
deleted, and once a log is gone nothing else tells of it. Only the live game counts (the log names its environment), not
the test servers. The logs know nothing of blueprints whose log is gone, so the list is never said to be complete.

No log tells whether a wipe took the blueprints, so the player says so (`wipe`). That only notes the day:
blueprint-logic.js decides from it which ones count, and nothing is deleted.
"""
import json
import threading
import time
from datetime import datetime
from pathlib import Path

from src.game_log import LogEvents, runs_of

FIRST = datetime(2026, 3, 1).timestamp()  # no log before has any
AGAIN_S = 86400  # read this much again: a log is still written to after the last look


class Blueprints:
	def __init__(self):
		self.lock = threading.Lock()
		self.path, self.read_to = None, 0
		self.found = {}  # (account, character, name): [(t, contract or None), …] every time it was received, oldest first
		self.wipes = []  # {id, at, account}
		self.last = None  # (t, account, character) that played last

	def open(self, path):
		self.path = Path(path)
		self.found, self.wipes, self.last, self.read_to = {}, [], None, 0  # nothing kept yet: all logs are read
		for file in (self.path, self._backup()):
			try:
				self._take(json.loads(file.read_text(encoding="utf-8")))
				return
			except FileNotFoundError:
				continue
			except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
				print(f"{file.name} can't be read: {error}")

	def _backup(self):
		return self.path.with_suffix(".backup.json")

	def _take(self, kept):
		found = {}
		for t, name, contract, character, account in kept["blueprints"]:
			found.setdefault((account, character, name), []).append((float(t), contract))
		last, read_to = tuple(kept["last"]) if kept["last"] else None, float(kept["read_to"])
		wipes = [{"id": int(one["id"]), "at": float(one["at"]), "account": one["account"]} for one in kept.get("wipes", [])]
		if "wipes" not in kept:
			read_to = 0  # from before each time was kept: read the logs once more
		self.found, self.wipes, self.last, self.read_to = {key: sorted(times, key=lambda one: one[0]) for key, times in found.items()}, wipes, last, read_to

	def _save(self):
		if not self.path:
			return
		rows = [[t, name, contract, character, account] for (account, character, name), times in self.found.items() for t, contract in times]
		text = json.dumps({"read_to": self.read_to, "last": self.last, "wipes": self.wipes, "blueprints": rows}, ensure_ascii=False)
		for file in (self.path, self._backup()):  # one after the other: one of them is always whole
			part = file.with_suffix(".part")
			part.write_text(text, encoding="utf-8")
			part.replace(file)

	def add(self, received, read_to=None, played=()):
		"""received: LogEvents.blueprints, (t, name, contract, character, account). played: more
		(t, account, character). Returns whether any name is new."""
		with self.lock:
			new = more = False
			self.last = max([one for one in (self.last, *played) if one], default=None)
			for t, name, contract, character, account in received:
				if self.last is None or t >= self.last[0]:
					self.last = (t, account, character)
				key = (account, character, name)
				times = self.found.setdefault(key, [])
				if any(abs(t - one[0]) < 1 for one in times):
					continue  # read before
				new, more = new or not times, True
				times.append((t, contract))
				times.sort(key=lambda one: one[0])
			if more or read_to:
				self.read_to = read_to or self.read_to
				try:
					self._save()
				except OSError as error:
					print(f"The blueprints couldn't be saved: {error}")
			return new

	def catch_up(self, logs, now=None):
		"""Read the logs written since the last time, at first all of them."""
		now = now or time.time()
		received, played = [], []
		for run in runs_of(logs, max(FIRST, self.read_to - AGAIN_S)):
			reader = LogEvents(lambda run=run: [run], 0)
			try:
				reader.read(0)
			except OSError:
				continue
			received += reader.blueprints
			if reader.environment == b"PUB" and reader.player:
				played.append((reader.run[1], reader.account.decode(), reader.player.decode()))
		self.add(received, now, played)

	def wipe(self, at):
		"""The game took the blueprints received before `at`. Raises OSError if it can't be kept."""
		with self.lock:
			key = max([int(time.time() * 1000), *(one["id"] + 1 for one in self.wipes)])
			self._keep([*self.wipes, {"id": key, "at": at, "account": self.last[1] if self.last else None}])

	def undo_wipe(self, key):
		"""Returns whether there was such a one."""
		with self.lock:
			left = [one for one in self.wipes if one["id"] != key]
			if len(left) == len(self.wipes):
				return False
			self._keep(left)
			return True

	def _keep(self, wipes):
		before, self.wipes = self.wipes, wipes
		try:
			self._save()
		except OSError:
			self.wipes = before
			raise

	def told_wipes(self):
		"""Those of the account shown, newest first: {id, at}."""
		with self.lock:
			own = [one for one in self.wipes if self.last and one["account"] == self.last[1]]
			return [{key: one[key] for key in ("id", "at")} for one in sorted(own, key=lambda one: -one["at"])]

	def everything(self):
		"""Newest first, each name once, from when it was first received: {name, t, contract}, and `again` with the later
		times [[t, contract], …] if there are any. A new character changes nothing: the game makes one at every wipe, and the
		one of Alpha 4.8 kept the blueprints. Other accounts on this PC are left out."""
		with self.lock:
			times = {}
			for (account, _, name), received in self.found.items():
				if account == self.last[1]:
					times.setdefault(name, []).extend(received)
		shown = []
		for name, received in times.items():
			(t, contract), *again = sorted(received, key=lambda one: one[0])
			shown.append({"name": name, "t": t, "contract": contract, **({"again": [list(one) for one in again]} if again else {})})
		return sorted(shown, key=lambda one: -one["t"])
