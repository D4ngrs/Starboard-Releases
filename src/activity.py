"""The activity list: ship kills, contracts, quantum jumps and money of the last seven days, for the Activity tile.

The events come from the history's Recorder (src/history.py). They are held in memory, so the tile also works with the
history off; after a start they are read back from its file."""
import time
from datetime import datetime, timedelta

GAP_S = 30 * 60  # as in history.py
KINDS = ("kill", "kill_likely", "ship_lost", "wreck", "contract_done", "contract_failed", "contract_left", "quantum", "balance")
DAYS = 7


def midnight(now, days_back=0):
	day = datetime.fromtimestamp(now).replace(hour=0, minute=0, second=0, microsecond=0)
	return (day - timedelta(days=days_back)).timestamp()


class Activity:
	LISTED = 400  # as many as the largest tile could show, and more

	def __init__(self):
		self.began = self.seen = None  # the session: its start, and when the game last sent something
		self.clear()

	def clear(self):
		self.events = []  # (t, kind, value, text)
		self.key, self.count = time.time_ns(), 0

	def add(self, t, kind, value=None, text=None):
		if kind in KINDS:
			self.events.append((t, kind, value, text))
			self.count += 1

	def forget(self, start, end):
		"""A session was deleted."""
		self.events = [event for event in self.events if not start <= event[0] <= end]
		self.count += 1  # the tiles load again

	def tick(self, now, begin=None):
		"""The game is sending. begin: when its session was started, or None without its log."""
		if begin:
			self.began = begin
		elif self.began is None or self.seen is None or not 0 <= now - self.seen <= GAP_S:
			self.began = now
		self.seen = now

	def fill(self, store, now):
		"""After a start: what the file has. The last session shows until the game is there again."""
		self.clear()
		for event in store.events(midnight(now, DAYS - 1), now):
			self.add(event["t"], event["kind"], event["value"], event["text"])
		last = store.sessions()[:1]
		if last:
			self.began, self.seen = last[0]["began"], last[0]["ended"]

	def news(self, now):
		"""For every message to the pages: changes when there is something new to load, also at midnight."""
		return f"{self.key}-{self.count}-{int(self.began or 0)}-{int(midnight(now))}"

	def everything(self, now):
		"""The counts of each period, where each began, and the newest events, newest first."""
		week = midnight(now, DAYS - 1)
		self.events = sorted((event for event in self.events if event[0] >= week), key=lambda event: event[0])
		since = {"session": self.began or now, "today": midnight(now), "week": week}
		return {"key": self.news(now), "since": since,
			"counts": {period: self._counts(start) for period, start in since.items()},
			"events": [list(event) for event in reversed(self.events[-self.LISTED:])]}

	def _counts(self, start):
		events = [event for event in self.events if event[0] >= start]
		counts = {kind: sum(event[1] == kind for event in events) for kind in KINDS if kind != "balance"}
		money = [event[2] or 0 for event in events if event[1] == "balance"]
		return {**counts, "earned": sum(value for value in money if value > 0), "spent": -sum(value for value in money if value < 0)}
