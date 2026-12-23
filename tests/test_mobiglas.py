"""The mobiGlas bar on drawn pictures, and the watcher that hides the overlay with it."""
import sys
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "src"))

import hud_overlay
from src import mobiglas


def screen(size=(3440, 1440), move=(0, 0), ground=20, mirrored=False):
	"""A game picture with the left end of the bar, moved like it sways."""
	image = Image.new("RGB", size, (ground, ground, ground))
	draw, k = ImageDraw.Draw(image), size[1] / 1440

	def line(points, light, width, inwards=0):
		points = [(size[0] / 2 + (x + inwards + move[0]) * k, (y + move[1]) * k) for x, y in points]
		draw.line(points, fill=(light // 2, light * 3 // 4, light), width=max(1, round(width * k)), joint="curve")
	line(mobiglas.INNER, 130, 5)
	line(mobiglas.OUTER, 230, 6)
	line(mobiglas.OUTER[2:-1], 200, 14, inwards=8)
	return image.transpose(Image.FLIP_LEFT_RIGHT) if mirrored else image


def alike(image):
	return mobiglas.alike(image.crop(mobiglas.place(*image.size)))


@pytest.mark.parametrize("size", [(3440, 1440), (2560, 1440), (1920, 1080), (3840, 2160)])
def test_finds_the_bar_at_every_size_and_while_it_sways(size):
	for move in ((0, 0), (30, 8), (-25, -8)):
		assert alike(screen(size, move)) >= mobiglas.OPEN
	assert alike(screen(size, ground=110)) >= mobiglas.OPEN


def test_nothing_else_is_the_bar():
	assert alike(Image.new("RGB", (3440, 1440))) <= mobiglas.CLOSED
	assert alike(screen(mirrored=True)) <= mobiglas.CLOSED
	stripes = Image.new("RGB", (3440, 1440))
	draw = ImageDraw.Draw(stripes)
	for y in range(1200, 1440, 24):
		draw.line([(0, y), (3440, y - 20)], fill=(200, 220, 255), width=6)
	assert alike(stripes) <= mobiglas.CLOSED


def test_the_watcher_hides_at_once_and_shows_after_two_looks():
	now, seen, state = [0.0], [None], {"on": True, "rect": (0, 0, 3440, 1440)}
	watch = hud_overlay.MobiglasWatch(lambda: state["rect"], lambda rect: seen[0], lambda: state["on"], clock=lambda: now[0])

	def look(value):
		seen[0] = value
		watch.step()
		return watch.open
	assert [look(value) for value in (False, None, True, None, False, True, False, False)] == [False, False, True, True, True, True, True, False]
	look(True)
	state["rect"] = None  # the game is covered or its overlay off
	assert look(True) is False
	state.update(rect=(0, 0, 3440, 1440), on=False)
	now[0] = 3
	assert look(True) is False
