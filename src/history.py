"""The history: flight values and events of every play session, in one SQLite file on this PC (history.db in the data
folder). The graphs, the activity list, the recorder and the History page read from it.

Recorder takes the real telemetry's payloads (never the demo's) and hands them over in batches; Store keeps them. All
writing happens in one thread of its own, so a slow disk never holds up the views. Names of players are never stored.

Times in the file are whole milliseconds since the epoch; the reading methods give seconds.
"""
import json
import sqlite3
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor

from src.activity import Activity
from src.game_log import FILLED

GAP_S = 30 * 60  # as in game_log.py: a crash or a restart within this time is still the same session
VERSION = 1
FLIGHT = ("speed", "altitude", "ground", "climb", "heading", "g")  # the columns of a sample
SCHEMA = f"""
CREATE TABLE sessions (id INTEGER PRIMARY KEY, began INTEGER NOT NULL, ended INTEGER NOT NULL, game REAL);
CREATE TABLE samples (t INTEGER PRIMARY KEY, {", ".join(f"{name} REAL" for name in FLIGHT)});
CREATE TABLE events (id INTEGER PRIMARY KEY, t INTEGER NOT NULL, kind TEXT NOT NULL, value REAL, text TEXT, data TEXT);
CREATE INDEX events_t ON events (t);
PRAGMA user_version = {VERSION};
"""
MB = 1024 * 1024


class NewerFile(Exception):
	"""The file was written by a later Starboard: left alone."""


def ms(seconds):
	return int(seconds * 1000)


FIRED_S = 60  # firing this long before a ship's end may have to do with it


class Store:
	"""The file. Usable from any thread."""

	def __init__(self, path, limit_mb=200):
		self.path, self.limit = path, limit_mb * MB
		self.lock = threading.Lock()
		try:
			self.db = self._open()
		except sqlite3.OperationalError:
			raise  # locked, or no access: the file itself may be fine
		except sqlite3.DatabaseError:
			# Damaged: put aside, never deleted.
			path.rename(path.with_name(f"history-broken-{time.strftime('%Y%m%d-%H%M%S')}.db"))
			for tail in ("-wal", "-shm"):
				path.with_name(path.name + tail).unlink(missing_ok=True)
			self.db = self._open()

	def _open(self):
		db = sqlite3.connect(self.path, check_same_thread=False, timeout=5)
		try:
			version = db.execute("PRAGMA user_version").fetchone()[0]
			if version > VERSION:
				raise NewerFile("The saved history was written by a newer version of Starboard")
			if not version:
				db.execute("PRAGMA auto_vacuum = INCREMENTAL")  # only possible before the first table
			db.execute("PRAGMA journal_mode = WAL")
			db.execute("PRAGMA synchronous = NORMAL")
			if not version:
				db.executescript("BEGIN;" + SCHEMA + "COMMIT;")
			return db
		except BaseException:
			db.close()
			raise

	def close(self):
		with self.lock:
			self.db.close()

	def write(self, samples, events, first, last, game):
		"""A batch: samples (t, *FLIGHT), events (t, kind, value, text, data as JSON), when its first and last frame came
		(ms), and when the game's session began (seconds) or None without its log."""
		with self.lock:
			with self.db:
				self._session(first, last, game)
				self.db.executemany(f"INSERT OR REPLACE INTO samples VALUES ({', '.join('?' * (1 + len(FLIGHT)))})", samples)
				self.db.executemany("INSERT INTO events (t, kind, value, text, data) VALUES (?, ?, ?, ?, ?)", events)
			self._trim()

	def _session(self, first, last, game):
		"""The last session goes on, by the rule of BalanceTracker, or a new one begins."""
		row = self.db.execute("SELECT id, ended, game FROM sessions ORDER BY began DESC LIMIT 1").fetchone()
		if row and (abs(row[2] - game) < 1 if game and row[2] else 0 <= first - row[1] <= ms(GAP_S)):
			self.db.execute("UPDATE sessions SET ended = MAX(ended, ?), game = COALESCE(game, ?) WHERE id = ?", (last, game, row[0]))
		else:
			self.db.execute("INSERT INTO sessions (began, ended, game) VALUES (?, ?, ?)", (first, last, game))

	def _size(self):
		pages, free, size = (self.db.execute(f"PRAGMA {name}").fetchone()[0] for name in ("page_count", "freelist_count", "page_size"))
		return (pages - free) * size

	def _trim(self):
		"""Over the limit the oldest flight values go. Events stay: they are small, and the lists live from them."""
		trimmed = False
		while self._size() > self.limit:
			with self.db:
				gone = self.db.execute("DELETE FROM samples WHERE t IN (SELECT t FROM samples ORDER BY t LIMIT 5000)").rowcount
			if not gone:
				break
			trimmed = True
		if trimmed:
			self.db.execute("PRAGMA incremental_vacuum").fetchall()
			self.db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()

	def clear(self):
		with self.lock:
			with self.db:
				for table in ("samples", "events", "sessions"):
					self.db.execute(f"DELETE FROM {table}")
			self.db.execute("VACUUM")  # nothing of it stays in the file
			self.db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()

	def delete(self, key):
		"""One session with all its values and events. Returns (began, ended) in seconds, or None if there is no such one."""
		with self.lock, self.db:
			row = self.db.execute("SELECT began, ended FROM sessions WHERE id = ?", (key,)).fetchone()
			if row:
				for table in ("samples", "events"):
					self.db.execute(f"DELETE FROM {table} WHERE t BETWEEN ? AND ?", row)
				self.db.execute("DELETE FROM sessions WHERE id = ?", (key,))
		return (row[0] / 1000, row[1] / 1000) if row else None

	def fill_events(self, found):
		"""Add what the older logs tell about the saved sessions (game_log.earlier_events): ships and blueprints that are missing, and
		names learned since. Returns the added ones. A deleted session stays deleted."""
		added = []
		with self.lock, self.db:
			spans = self.db.execute("SELECT began, ended FROM sessions").fetchall()
			marks = ", ".join("?" * len(FILLED))
			for at, kind, text, about in found:
				t, data = ms(at), json.dumps(about) if about else None
				if not any(began <= t <= ended for began, ended in spans):
					continue
				same = self.db.execute(f"SELECT id, kind, data FROM events WHERE t BETWEEN ? AND ? AND text = ? COLLATE NOCASE AND kind IN ({marks})", (t - 1, t + 1, text, *FILLED)).fetchone()
				if not same:
					self.db.execute("INSERT INTO events (t, kind, text, data) VALUES (?, ?, ?, ?)", (t, kind, text, data))
					added.append((at, kind, text))
				elif about and (known := json.loads(same[2] or "{}")) != (data := {**about, **({"fired": True} if known.get("fired") else {})}):
					data = json.dumps(data)
					self.db.execute("UPDATE events SET data = ? WHERE id = ?", (data, same[0]))
		return added

	def _read(self, sql, values=()):
		with self.lock:
			return self.db.execute(sql, values).fetchall()

	def size(self):
		with self.lock:
			return self._size()

	def samples(self, start=0, end=1e11):
		rows = self._read(f"SELECT t, {', '.join(FLIGHT)} FROM samples WHERE t BETWEEN ? AND ? ORDER BY t", (ms(start), ms(end)))
		return [{"t": row[0] / 1000, **dict(zip(FLIGHT, row[1:]))} for row in rows]

	def events(self, start=0, end=1e11):
		rows = self._read("SELECT t, kind, value, text, data FROM events WHERE t BETWEEN ? AND ? ORDER BY t, id", (ms(start), ms(end)))
		return [{"t": t / 1000, "kind": kind, "value": value, "text": text, "data": json.loads(data) if data else None} for t, kind, value, text, data in rows]

	def sessions(self):
		"""Newest first."""
		return [{"id": key, "began": began / 1000, "ended": ended / 1000} for key, began, ended in self._read("SELECT id, began, ended FROM sessions ORDER BY began DESC")]

	def flight(self, key, points=600):
		"""One session's flight values for a graph, at most `points` rows of [t, speed, altitude, g], each the highest of
		`step` seconds. None if there is no such session."""
		row = self._read("SELECT began, ended FROM sessions WHERE id = ?", (key,))
		if not row:
			return None
		began, ended = row[0]
		step = max(ms(Recorder.SAMPLE_S), (ended - began) // points + 1)
		rows = self._read("SELECT MIN(t), MAX(speed), MAX(altitude), MAX(g) FROM samples WHERE t BETWEEN ? AND ? GROUP BY (t - ?) / ? ORDER BY 1", (began, ended, began, step))
		return {"step": step / 1000, "samples": [[t / 1000, *(None if value is None else round(value, 2) for value in values)] for t, *values in rows]}

	def page(self, since=0):
		"""For the History page: the sessions that ended after `since`, newest first, and everything that happened in them,
		oldest first, as [t, kind, value, text, new balance, about]; about: only for destroyed ships and blueprints (LogEvents)."""
		sessions = [session for session in self.sessions() if session["ended"] >= since]
		events = self.events(min(session["began"] for session in sessions)) if sessions else []
		return {"sessions": sessions, "events": [
			[event["t"], event["kind"], event["value"], event["text"], (event["data"] or {}).get("balance"), *([event["data"]] if event["kind"] in FILLED and event["data"] else [])] for event in events]}

	def summary(self):
		count, since = self._read("SELECT COUNT(*), MIN(began) FROM sessions")[0]
		return {"sessions": count, "since": since / 1000 if since else None, "size_mb": round(self.size() / MB, 1)}


class Settled:
	"""A value that counts as changed once the new one has lasted. The first one seen is no news."""

	def __init__(self, seconds):
		self.seconds = seconds
		self.reset()

	def reset(self):
		self.known, self.value, self.next, self.since = False, None, None, None

	def update(self, value, now):
		"""(old value, when it changed) once a change has settled, else None."""
		if not self.known:
			self.known, self.value = True, value
		elif value == self.value:
			self.since = None
		elif self.since is None or value != self.next:
			self.next, self.since = value, now
		elif now - self.since >= self.seconds:
			old, at = self.value, self.since
			self.value, self.since = value, None
			return old, at
		return None


class Recent:
	"""The flight values and events of the last half hour, in memory: what the graphs show, also with the history off.
	Samples and events are counted, so a page that missed one notices it and asks for everything again."""
	KEEP_S = 30 * 60
	VALUES = ("speed", "altitude", "ground", "climb", "g")  # the columns the graphs draw

	def __init__(self):
		self.samples, self.events = deque(), deque()
		self.clear()

	def clear(self):
		self.samples.clear()
		self.events.clear()
		self.key, self.count, self.event_count, self.now = time.time_ns(), 0, 0, None

	def tick(self, now):
		if self.now is not None and now < self.now - 1:
			self.clear()  # the PC's clock was set back
		self.now = now
		for kept in (self.samples, self.events):
			while kept and kept[0][0] < now - self.KEEP_S:
				kept.popleft()

	def add(self, t, values):
		self.samples.append([round(t, 2), *(None if value is None else round(value, 2) for value in values)])
		self.count += 1

	def event(self, t, kind, text=None):
		self.events.append([round(t, 2), kind, text])
		self.event_count += 1

	def forget(self, start, end):
		"""A session was deleted. The new key makes the pages load again."""
		self.samples = deque(sample for sample in self.samples if not start <= sample[0] <= end)
		self.events = deque(event for event in self.events if not start <= event[0] <= end)
		self.key = time.time_ns()

	def fill(self, store, now):
		"""After a start: what the file has of the last half hour."""
		self.tick(now)
		for sample in store.samples(now - self.KEEP_S, now):
			self.add(sample["t"], [sample[name] for name in self.VALUES])
		for event in store.events(now - self.KEEP_S, now):
			self.event(event["t"], event["kind"], event["text"])

	def news(self):
		"""For every message to the pages: the newest sample and event, and how many there have been."""
		return {"key": str(self.key), "now": self.now, "n": self.count, "events_n": self.event_count,
			"sample": self.samples[-1] if self.samples else None, "event": self.events[-1] if self.events else None}

	def everything(self):
		return {"key": str(self.key), "now": self.now, "n": self.count, "events_n": self.event_count,
			"samples": list(self.samples), "events": list(self.events)}


class Recorder:
	"""What is worth keeping of each telemetry payload. The last half hour stays in memory
	(recent); without a store (tests, mock data, the demo) or switched off, nothing else is kept."""
	SAMPLE_S = 0.25
	WRITE_S = 5  # so much is lost at most when Starboard is ended hard

	def __init__(self):
		self.store = self.error = None
		self.recent, self.fps, self.activity = Recent(), Recent(), Activity()  # fps: [t, frames per second], in memory only
		self.on = True
		self.writer = None
		self.samples, self.events = [], []
		self.first = self.last = self.game = None
		self.sampled = self.fps_at = 0.0
		self.shots = deque(maxlen=400)  # when the player fired a ship's or a turret's weapons
		self.player = self.balance = None
		self.ship, self.landed = Settled(2), Settled(1)
		self._forget()

	def _forget(self):
		"""The player wasn't in the game: what comes next is where they are, not a change."""
		self.ship.reset()
		self.landed.reset()
		self.quantum = self.destination = self.down = None

	def open(self, path, limit_mb):
		try:
			self.store = Store(path, limit_mb)
			self.writer = ThreadPoolExecutor(1, thread_name_prefix="history")
		except (NewerFile, sqlite3.Error, OSError) as error:
			self.store, self.error = None, str(error)
			print(f"No history: {error}")

	def remember(self, now):
		"""Fill the graphs' and the activity list's memory from the file, after a start."""
		if self.store and self.on:
			try:
				self.recent.fill(self.store, now)
				self.activity.fill(self.store, now)
			except sqlite3.Error as error:
				print(f"No earlier values for the graphs and the activity list: {error}")

	def close(self):
		if self.store:
			self.flush()
			self.writer.shutdown()
			self.store.close()
			self.store = None

	def switch(self, on):
		if self.on and not on:
			self._forget()
			self.player = None
			if self.store:
				self._hand_over()  # what came before still counts
		self.on = on

	def limit(self, limit_mb):
		if self.store:
			self.store.limit = limit_mb * MB

	def frame(self, payload, now, player="", game=None):
		"""One payload of the real game. now: seconds since the epoch; game: the game_log.Session or None."""
		self.recent.tick(now)
		self.fps.tick(now)
		if payload["game"] != "GAME_STATE_IN_GAME":
			self._forget()
			return
		if payload["frozen"]:
			return
		self.activity.tick(now, game.begin if game else None)
		if self.keeping:
			self.first, self.last = self.first or ms(now), ms(now)
			self.game = game.begin if game else None
		info = payload["info"]
		self._sample(info["flight"], now)
		performance = info.get("performance")
		if performance and performance["fps"] and not 0 <= now - self.fps_at < self.SAMPLE_S - 0.01:
			self.fps_at = now
			self.fps.add(now, [performance["fps"]])
		self._money(info["you"]["uec"], player, now)
		self._travel(payload, info, now)
		self._health(info["you"].get("state"), now)
		if self.keeping and (now - self.first / 1000 >= self.WRITE_S or now < self.first / 1000):
			self._hand_over()

	def firing(self, now):
		"""The game sends the recoil of the player's weapons, in a ship or a turret."""
		if not self.shots or not 0 <= now - self.shots[-1] < 0.25:
			self.shots.append(now)

	def happened(self, events):
		"""What the game's log told (game_log.LogEvents): (t, kind, text) and for destroyed ships and blueprints more about them."""
		for at, kind, text, *about in events:
			more = dict(about[0] or {}) if about else {}
			if kind == "wreck" and any(at - FIRED_S <= shot <= at + 1 for shot in self.shots):
				more["fired"] = True  # whether that makes it a likely assist: history-logic.js
			self._event(at, kind, text=text, **more)
			if self.keeping:  # written also when no frame comes any more
				self.first, self.last = min(self.first or ms(at), ms(at)), max(self.last or 0, ms(at))

	@property
	def keeping(self):
		return bool(self.store and self.on)

	def _event(self, at, kind, value=None, text=None, **data):
		self.recent.event(at, kind, text)
		self.activity.add(at, kind, value, text)
		if self.keeping:
			self.events.append((ms(at), kind, value, text, json.dumps(data) if data else None))

	def _sample(self, flight, now):
		if flight and not 0 <= now - self.sampled < self.SAMPLE_S - 0.01:
			self.sampled = now
			values = {name: flight["radar_altitude" if name == "ground" else name] for name in FLIGHT}
			self.recent.add(now, [values[name] for name in Recent.VALUES])
			if self.keeping:
				self.samples.append((ms(now), *values.values()))

	def _money(self, balance, player, now):
		if not balance or not player:
			return  # 0: the game doesn't know it yet
		if player == self.player and balance != self.balance:
			self._event(now, "balance", balance - self.balance, balance=balance)
		self.player, self.balance = player, balance

	def _travel(self, payload, info, now):
		name, flight, quantum = payload["vehicle_name"] if payload["vehicle"] else "", info["flight"], info["quantum"]
		changed = self.ship.update(name, now)
		if changed:
			self._event(changed[1], "ship" if name else "ship_left", text=name or changed[0])
			self.landed.reset()
		if flight and name == self.ship.value:
			changed = self.landed.update(bool(flight["landed"]), now)
			if changed:
				self._event(changed[1], "landed" if flight["landed"] else "take_off", text=name)
		if not quantum:
			self.quantum = None  # out of the seat: how the journey ends isn't seen
			return
		self.destination = quantum["destination"] or self.destination  # not in every frame
		traveling = quantum["state"] == "traveling"
		if self.quantum is not None and traveling != self.quantum:
			self._event(now, "quantum" if traveling else "quantum_end", text=self.destination)
			if not traveling:
				self.destination = None
		self.quantum = traveling

	def _health(self, state, now):
		down = state.get("down") if state else self.down
		if down and down != self.down:
			self._event(now, down)
		self.down = down

	def _hand_over(self):
		if self.first is None:
			return None
		batch = self.samples, self.events, self.first, self.last, self.game
		self.samples, self.events, self.first, self.last = [], [], None, None
		return self.writer.submit(self._write, batch)

	def _write(self, batch):
		try:
			self.store.write(*batch)
			self.error = None
		except (sqlite3.Error, OSError) as error:  # a full disk, for example
			if self.error is None:
				print(f"History not saved: {error}")
			self.error = str(error)

	def flush(self):
		"""Write what is waiting, and wait for it."""
		if self.store:
			self._hand_over()
			self.writer.submit(lambda: None).result()  # also for a batch handed over just before

	def clear(self):
		"""Delete everything; recording goes on with a new session."""
		self.samples, self.events, self.first = [], [], None
		self.recent.clear()
		self.fps.clear()
		self.activity.clear()
		if self.store:
			self.writer.submit(self.store.clear).result()

	def delete(self, key):
		"""One session, from the file and from memory. Returns (began, ended), or None if there is no such one."""
		if not self.store:
			return None
		self.flush()
		times = self.writer.submit(self.store.delete, key).result()
		if times:
			self.recent.forget(*times)
			self.activity.forget(*times)
		return times

	def status(self):
		return {"on": self.on, "error": self.error, **(self.store.summary() if self.store else {"sessions": 0, "since": None, "size_mb": 0}), "available": bool(self.store)}
