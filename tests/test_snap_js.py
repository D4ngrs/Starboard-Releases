import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_snap_logic():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "snap.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_tile_text_rule():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "tile-text.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_sample_ship():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "sample.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_group_move():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "group.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_hit_sides():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "hit-sides.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_overlay_tiles():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "overlay-tiles.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_overlay_logic():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "overlay-logic.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_overlay_grid():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "overlay-grid.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_app_supervisor():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "supervisor.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_app_backend():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "backend.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_app_tasks():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "tasks.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_setup_logic():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "setup-logic.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_two_copies():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "copies.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_updater():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "updater.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_maker_logos():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "makers.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_gauges_and_safety_press_with_node():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "gauges.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_look_logic():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "look.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_scan_areas():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "scan-areas.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_graph_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "graph.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_combo_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "combo.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_way_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "way.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_track_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "track.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_activity_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "activity.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_history_page_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "history.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_map_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "map.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_flight_display_js():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "flight-display.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_one_layout_for_all_tiles():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "stack.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


def test_touch_window():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "touch-window.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr


def test_practice_pages():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "practice.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


def test_help():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "help.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_qr_code():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "qr.test.mjs")], capture_output=True, text=True)
	assert result.returncode == 0, result.stderr + result.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")
def test_blueprints():
	result = subprocess.run(["node", str(ROOT / "tests" / "js" / "blueprints.test.mjs")], capture_output=True, text=True, encoding="utf-8")
	assert result.returncode == 0, result.stderr
