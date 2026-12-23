"""Whether the mobiGlas is open: the telemetry doesn't say, but its bar at the bottom of the screen is always there.

Compared is the bar's rounded left end, drawn here: it stays the same whichever tab is selected. (The right end doesn't:
the Vehicles tab grows over it, and ship displays shine through it.) The bar sways a little, so it is searched near its place.
"""
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFilter

from src.screen_reader import Pattern, window

CELL = 5  # px of a 1440 px high picture per compared point
SWAY = (60, 25)  # how far the end may be from its place: on foot the bar is narrower and higher than in a ship
# How alike it must be. In 1743 game pictures of 2026: 0.68 or more with the mobiGlas open (less on very bright
# backgrounds), 0.56 or less without it. In between it stays as it was.
OPEN, CLOSED = 0.64, 0.58
# In px of a 1440 px high picture, x from the middle of the screen: the box, and the outer and inner line in it.
BOX = (-1022, 1262, -886, 1402)
OUTER = ((-880, 1284), (-938, 1286), (-968, 1292), (-986, 1302), (-994, 1314), (-998, 1330), (-1001, 1350), (-1001, 1364), (-994, 1376), (-976, 1384), (-940, 1387), (-880, 1387))
INNER = ((-880, 1291), (-930, 1294), (-956, 1302), (-972, 1316), (-980, 1334), (-985, 1352), (-982, 1366), (-968, 1376), (-936, 1380), (-880, 1380))


@lru_cache(maxsize=None)
def end():
	left, top, right, bottom = BOX
	image = Image.new("L", (right - left, bottom - top), 0)
	draw = ImageDraw.Draw(image)
	outer, inner = ([(x - left, y - top) for x, y in line] for line in (OUTER, INNER))
	draw.line(inner, fill=90, width=5, joint="curve")
	for step in (0.75, 0.5, 0.25, 0):  # around the curve the light fades inwards
		line = [(x + (ix - x) * step, y + (iy - y) * step) for (x, y), (ix, iy) in zip(outer[2:-1], _along(inner, len(outer))[2:-1])]
		draw.line(line, fill=round(255 - 170 * step), width=7, joint="curve")
	draw.line(outer, fill=255, width=5, joint="curve")
	return Pattern(image.filter(ImageFilter.GaussianBlur(2)).resize(((right - left) // CELL, (bottom - top) // CELL), Image.BOX), "mobiglas")


def _along(line, count):
	"""The line with as many points as another one."""
	steps = [i * (len(line) - 1) / (count - 1) for i in range(count)]
	return [tuple(a + (b - a) * (step % 1) for a, b in zip(line[int(step)], line[min(int(step) + 1, len(line) - 1)])) for step in steps]


def place(width, height):
	"""The part of the game's picture to look at (left, top, right, bottom in px): the box and its sway."""
	k = height / 1440
	left, top, right, bottom = BOX
	return (round(width / 2 + (left - SWAY[0]) * k), round((top - SWAY[1]) * k), round(width / 2 + (right + SWAY[0]) * k), round((bottom + SWAY[1]) * k))


def alike(picture):
	"""How alike the bar's end is at best, up to 1. picture: the game's picture at place()."""
	pattern = end()
	w, h = pattern.size
	size = w + 2 * SWAY[0] // CELL, h + 2 * SWAY[1] // CELL
	data = picture.convert("L").resize(size, Image.BOX).tobytes()
	across, down = size[0] - w, size[1] - h

	def at(x, y):
		return pattern.match(window(data, size[0], x, y, w, h)), x, y
	_, x, y = max(at(x, y) for y in range(0, down + 1, 2) for x in range(0, across + 1, 2))
	return max(at(px, py) for py in range(max(0, y - 1), min(down, y + 1) + 1) for px in range(max(0, x - 1), min(across, x + 1) + 1))[0]
