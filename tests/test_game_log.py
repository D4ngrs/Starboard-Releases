import os
import time
from datetime import datetime, timezone

from src.game_log import PlayTime, Session, session, started_at

NOW = datetime(2026, 12, 23, 3, 0, tzinfo=timezone.utc).timestamp()


def write(path, start, end):
	path.parent.mkdir(parents=True, exist_ok=True)
	stamp = datetime.fromtimestamp(start, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.500Z")
	path.write_text(f'<{stamp}> BackupNameAttachment=" Build(1)"\n<{stamp}> Log started\n', encoding="utf-8")
	os.utime(path, (end, end))
	return path


def test_start_of_the_game(tmp_path):
	assert started_at(write(tmp_path / "Game.log", NOW - 600, NOW)) == NOW - 599.5
	(tmp_path / "odd.log").write_text("no time here")
	assert started_at(tmp_path / "odd.log") is None
	assert started_at(tmp_path / "missing.log") is None


def test_a_crash_goes_on_and_a_break_does_not(tmp_path):
	log = write(tmp_path / "LIVE/Game.log", NOW - 3600, NOW)
	old = tmp_path / "LIVE/logbackups"
	assert session([log]) == Session(NOW - 3599.5, 0, NOW - 3599.5)
	write(old / "Game Build(1) b.log", NOW - 7200, NOW - 3700)  # crashed, started again 100 s later
	write(old / "Game Build(1) a.log", NOW - 20000, NOW - 10000)  # a break of 2800 s before that
	write(old / "PSOCacheGen Build(1).log", NOW - 3650, NOW - 3640)  # not a game
	write(old / "Game Build(1) copied.log", NOW - 90000, NOW)
	assert session([log]) == Session(NOW - 3599.5, 3499.5, NOW - 7199.5, NOW - 10000)
	(old / "Game Build(1) a.log").write_text("<2026-12-22T00:00:00Z> Build(2)")  # another version: the balance may be another
	os.utime(old / "Game Build(1) a.log", (NOW - 10000, NOW - 10000))
	assert session([log]).last_end is None


def test_the_running_channel_counts(tmp_path):
	live = write(tmp_path / "LIVE/Game.log", NOW - 90000, NOW - 80000)
	ptu = write(tmp_path / "PTU/Game.log", NOW - 600, NOW)
	assert session([live, ptu, tmp_path / "EPTU/Game.log"])[0] == NOW - 599.5
	assert session([]) is None


def test_minutes_and_never_writing(tmp_path):
	log = write(tmp_path / "Game.log", NOW - 600, NOW)
	before = (log.read_bytes(), log.stat().st_mtime_ns, sorted(tmp_path.iterdir()))
	played = PlayTime(lambda: [log])
	played.minutes(NOW)
	for _ in range(200):
		if not played.looking:
			break
		time.sleep(0.01)
	assert round(played.minutes(NOW + 30)) == 10
	assert before == (log.read_bytes(), log.stat().st_mtime_ns, sorted(tmp_path.iterdir()))
	assert PlayTime(lambda: []).minutes(NOW) is None
