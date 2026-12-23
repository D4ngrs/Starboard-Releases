"""The first-start test (app/main.js, --first-start-test) must never use or remove the user's own data."""
from pathlib import Path

MAIN = (Path(__file__).resolve().parents[1] / "app" / "main.js").read_text(encoding="utf-8")


def test_test_folder_is_its_own_and_the_only_one_removed():
	assert 'const testDir = path.join(app.getPath("temp"), "starboard-first-start-test");' in MAIN
	assert "const dataDir = copies.chooseDataDir({ packaged, firstStart, repo, testDir," in MAIN  # copies.test.mjs
	assert MAIN.count("rmSync(") == 1 and "fs.rmSync(testDir," in MAIN


def test_lock_is_taken_before_anything_is_removed():
	# prepare() is the only place that removes or writes anything, and runs only once this copy has the lock.
	body = MAIN[MAIN.index("function prepare() {"):]
	assert body.index("fs.rmSync(testDir,") < body.index("\n\t}\n")
	calls = [line.strip() for line in MAIN.splitlines() if "prepare()" in line and "function" not in line]
	assert calls == ["if (locked) prepare();", "if (locked) prepare();"]
