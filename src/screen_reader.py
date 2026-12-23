"""Reads single HUD elements off a picture of the game: symbols by their shape, numbers next to them by their digits.

For what the telemetry doesn't have. Only Pillow, no text recognition package: a HUD element always looks the same, so
comparing it with drawn templates finds it on any background, bright ground included. A template is a greyscale picture
of a symbol or digit; the measure is the normalized correlation (1 = same shape; brightness and contrast don't matter).

Signature marker: a map pin on an oval base in a tinted box, the number to its right ("3,170").
"""
import re
from functools import lru_cache
from math import cos, radians, sin
from operator import mul

from PIL import Image, ImageChops, ImageDraw, ImageFilter

PIN = 20  # px: the size every pin is scaled to before it is compared; the marker's proportions follow from it
PIN_SIZES = (16, 48)  # px wide on the screen, from 1080p to 4K
PIN_MATCH = 0.68
PIN_ROUGH = 0.45  # at half the size, a pixel or two off
BRIGHTER = (12, 36)  # than the surroundings: the first for bright ground, the second for a marker on dark
SCALE = 30  # px wide: the pin in the enlarged picture its number is read from
DIGIT_H = 17  # px there
DIGIT_MATCH = 0.60
KEEP = 8  # readings followed per step
CLOSE = 0.03  # how much less alike than the likeliest reading another one may be
UNSURE = 0.015  # two signatures this near each other: rather no number than the wrong one
SURE = 0.8  # no need to try the marker leaning
SEARCH = (0.08, 0.06, 0.92, 0.85)  # where the marker can be, as parts of the game window
MIDDLE = (0.27, 0.18, 0.73, 0.75)  # where the player looks: a third of that, so searched in a third of the time


try:
	from math import sumprod as dot  # twice as fast; since Python 3.12
except ImportError:
	def dot(a, b):
		return sum(map(mul, a, b))


class Pattern:
	"""A template ready for comparing: zero mean, length 1."""

	def __init__(self, image, name=""):
		data = list(image.convert("L").tobytes())
		mean = sum(data) / len(data)
		values = [value - mean for value in data]
		norm = dot(values, values) ** 0.5
		self.name, self.size, self.values = name, image.size, [value / norm for value in values]

	def match(self, window):
		"""-1..1 for a window (bytes) of the same size. Flat windows match nothing."""
		n = len(window)
		total = sum(window)
		spread = dot(window, window) - total * total / n
		return dot(self.values, window) / spread ** 0.5 if spread > n * 30 else 0.0


def window(data, width, x, y, w, h):
	return b"".join([data[row + x:row + x + w] for row in range(y * width, (y + h) * width, width)])


@lru_cache(maxsize=None)
def pin_pattern(px=PIN):
	k = 8
	image = Image.new("L", (PIN * k, PIN * k), 0)
	draw = ImageDraw.Draw(image)
	draw.ellipse([0, 15.6 * k, 20 * k, 20 * k], fill=255)
	draw.polygon([(5 * k, 7.6 * k), (15 * k, 7.6 * k), (10 * k, 16.5 * k)], fill=255)
	draw.ellipse([4.2 * k, 0, 15.8 * k, 11.6 * k], fill=255)
	draw.ellipse([7.2 * k, 3 * k, 12.8 * k, 8.6 * k], fill=0)
	return Pattern(image.resize((px, px), Image.BOX).filter(ImageFilter.GaussianBlur(0.5 * px / PIN)), "pin")


def _arc(x, y, rx, ry, start, end):
	"""Points on an ellipse; degrees, 0 = right, 90 = down."""
	return [(x + rx * cos(radians(start + (end - start) * i / 10)), y + ry * sin(radians(start + (end - start) * i / 10))) for i in range(11)]


def _strokes(char, foot):
	"""A digit as lines in a box from (0, 0) to (1, 1): narrow, upright, round corners, like a road sign."""
	r = 0.24  # a round end's height
	if char == "0":
		return [_arc(0.5, r, 0.5, r, 180, 360) + _arc(0.5, 1 - r, 0.5, r, 0, 180) + [(0, r)]]
	if char == "1":
		return [[(0.12, 0.16), (0.55, 0), (0.55, 1)]] + ([[(0.05, 1), (1, 1)]] if foot else [])
	if char == "2":
		return [_arc(0.5, r, 0.5, r, 180, 370) + [(0.9, 0.42), (0, 1), (1, 1)]]
	if char == "3":
		return [_arc(0.5, r, 0.48, r, 190, 360) + _arc(0.45, 0.24, 0.53, 0.23, 10, 90) + [(0.35, 0.47)], [(0.45, 0.47)] + _arc(0.5, 0.735, 0.5, 0.265, 270, 530)]
	if char == "4":
		return [[(0.6, 0), (0, 0.72), (1, 0.72)], [(0.72, 0.45), (0.72, 1)]]
	if char == "5":
		return [[(0.95, 0), (0.08, 0), (0.05, 0.45)] + _arc(0.5, 0.69, 0.5, 0.31, 230, 530)]
	if char == "6":
		return [_arc(0.5, r, 0.5, r, 350, 180) + [(0, 1 - r)] + _arc(0.5, 0.71, 0.5, 0.29, 180, -180)]
	if char == "7":
		return [[(0, 0), (1, 0), (0.35, 1)]]
	if char == "8":
		return [_arc(0.5, 0.23, 0.46, 0.23, 0, 360), _arc(0.5, 0.73, 0.5, 0.27, 0, 360)]
	return [[(1 - x, 1 - y) for x, y in _strokes("6", foot)[0]]]


def _digit(char, width, stroke, foot):
	"""`width` x DIGIT_H px with one empty pixel around it: the edge is part of the shape."""
	k = 8
	image = Image.new("L", ((width + 2) * k, (DIGIT_H + 2) * k), 0)
	draw = ImageDraw.Draw(image)
	pen = round(stroke * k)
	left, top = k + pen / 2, k + pen / 2
	for line in _strokes(char, foot):
		points = [(left + x * (width * k - pen), top + y * (DIGIT_H * k - pen)) for x, y in line]
		draw.line(points, fill=255, width=pen, joint="curve")
		for x, y in (points[0], points[-1]):
			draw.ellipse([x - pen / 2, y - pen / 2, x + pen / 2, y + pen / 2], fill=255)
	return Pattern(image.resize((width + 2, DIGIT_H + 2), Image.BOX).filter(ImageFilter.GaussianBlur(BLUR)), char)


# The marker's digits differ by ship: (width, width of the 1, stroke, a foot under the 1, the space between two digits,
# the space with the comma in it), in px of the enlarged picture.
STYLES = (
	(8, 6, 2.4, False, (-1, 3), (2, 7)),
	(8, 6, 3, False, (-1, 3), (2, 7)),
	(9, 6, 2.6, False, (-1, 3), (2, 7)),
	(9, 6, 3.2, False, (-1, 3), (2, 7)),
	(10, 6, 2.8, False, (-1, 3), (2, 7)),
	(9, 8, 3, True, (3, 7), (15, 23)),
	(13, 7, 3, False, (-1, 3), (2, 7)),
)
BLUR = 0.7


@lru_cache(maxsize=None)
def digit_patterns():
	return [([_digit(char, one if char == "1" else width, stroke, foot) for char in "0123456789"], (space, comma))
		for width, one, stroke, foot, space, comma in STYLES]


def find_pins(image, sizes=PIN_SIZES):
	"""[(score, x, y, size)] of the marker's pins, best first. The pin's colour changes with the light: what hides it
	in one channel (white on a blue sky) shows it in another."""
	red, green, blue = image.split()
	pins = []
	for channel in (image.convert("L"), ImageChops.darker(ImageChops.darker(red, green), blue), ImageChops.lighter(red, green)):
		around = channel.reduce(4).filter(ImageFilter.BoxBlur(5)).resize(channel.size)
		bright, seen = ImageChops.subtract(channel, around), set()
		for least in BRIGHTER:
			pins += _pins_in(channel, bright.point([0] * least + [255] * (256 - least)).tobytes(), *sizes, seen)
	kept = []
	for pin in sorted(pins, reverse=True):
		if not any(abs(pin[1] - other[1]) < other[3] and abs(pin[2] - other[2]) < other[3] for other in kept):
			kept.append(pin)
	return kept


def _pins_in(channel, mask, low, high, seen):
	"""`mask`: 255 where the channel is brighter than its surroundings; the base is a short, wide stroke in it. `seen`:
	the places in this channel that were looked at already."""
	width, height = channel.size
	bases = []
	for hit in re.finditer(rb"(?<!\xff)\xff{%d,%d}(?!\xff)" % (int(low * 0.6), high), mask):
		start, length = hit.start(), hit.end() - hit.start()
		x, y = start % width, start // width
		if x + length > width or y < length or (x // 3, y // 3, length // 3) in seen:
			continue
		# Cheap checks first: the pin stands on the middle of its base, with nothing beside it.
		row = start - width * int(length * 0.4)
		if b"\xff" not in mask[row + length // 2 - 3:row + length // 2 + 4]:
			continue
		if mask.count(b"\xff", row, row + length // 6) + mask.count(b"\xff", row + length - length // 6, row + length) > length // 6:
			continue
		head = start - width * int(length * 0.7)
		if mask.count(b"\xff", head + length // 5, head + length - length // 5) < 3:
			continue
		seen.add((x // 3, y // 3, length // 3))
		bases.append((x, y, length))
	pins = []

	def at(left, top, size, px=PIN):
		if left < 0 or top < 0 or left + size > width or top + size > height:
			return (0, 0, 0, 0)
		return (pin_pattern(px).match(channel.resize((px, px), Image.BILINEAR, (left, top, left + size, top + size)).tobytes()), left, top, size)

	for x, y, length in bases:
		size = max(low, min(high, length + 1))
		if max(at(x, y + dy - round(size * 0.93), size, PIN // 2)[0] for dy in (0, 2)) < PIN_ROUGH:
			continue  # small and quick first: most candidates end here
		best = (0, 0, 0, 0)
		for size in range(max(low, length - 1), min(high, length + 4) + 1):
			best = max(best, *(at(x - (size - length) // 2, y + dy - round(size * 0.93), size) for dy in range(-1, 5)))
		if best[0] >= PIN_MATCH:
			pins.append(best)
	return pins


FIRST_DIGIT = (2, 12)  # where the number starts, from the strip's left edge
ROWS = (5, 11)  # the digits' top edge
LEANS = (0, 0.07, -0.07)  # the marker leans with the head: px down per px to the right


def _likeness(pattern, data, w, x, y, windows):
	"""(-1..1, y); `windows` keeps each window's bytes and spread for the other digits of the same size."""
	key = (x, y, pattern.size[0])
	if key not in windows:
		part = window(data, w, x, y, *pattern.size)
		total = sum(part)
		spread = dot(part, part) - total * total / len(part)
		windows[key] = (part, spread ** 0.5 if spread > len(part) * 30 else 0)
	part, spread = windows[key]
	return (dot(pattern.values, part) / spread if spread else 0.0, y)


def read_digits(image, left, top, size, style=None):
	"""[(points, digits, mean score, style), ...] of the number right of a pin ("3,170" -> "3170"), likeliest first.
	`style`: the only one of STYLES to try."""
	only = style
	w, h, k = round(4.5 * SCALE), round(1.1 * SCALE), size / SCALE
	red, green, blue = image.split()
	white = ImageChops.darker(ImageChops.darker(red, green), blue)  # the digits are white, the box is tinted
	found = {}
	# The pin's size is only known to the pixel: a slightly larger or smaller number is tried too.
	for grow, lean in [(1, lean) for lean in LEANS] + [(1.05, 0), (0.95, 0)]:
		z = k * grow
		data = white.transform((w, h), Image.AFFINE, (z, 0, left + size * 1.1, lean * z, z, top + size * lean), Image.BICUBIC).tobytes()
		windows = {}
		for number, (style, spaces) in enumerate(digit_patterns()):
			if only is not None and number != only:
				continue
			hits = []
			if not any(_likeness(pattern, data, w, x, y, windows)[0] >= DIGIT_MATCH
					for pattern in style[1:] for x in range(FIRST_DIGIT[0] - 1, FIRST_DIGIT[1], 2) for y in range(ROWS[0], ROWS[1] + 1, 2)):
				continue  # no number starts here in this style
			for pattern in style:
				pw, ph = pattern.size
				row = []
				for x in range(w - pw + 1):
					row.append(max(_likeness(pattern, data, w, x, y, windows) for y in range(ROWS[0], ROWS[1] + 1)))
				for x, (score, y) in enumerate(row):
					if score >= DIGIT_MATCH and score == max(row[max(0, x - 1):x + 2])[0]:
						hits.append((x + 1, x + pw - 1, y, score, pattern.name))
			hits.sort()
			def empty(x1, x2, y):
				"""Only a comma between x1 and x2: nothing bright in the digits' upper half."""
				rows = [data[row * w + x1 - 8:row * w + x2 + 8] for row in range(y + 2, y + 2 + DIGIT_H // 2)]
				low, high = min(map(min, rows)), max(map(max, rows))
				gap = b"".join(row[9:-9] for row in rows)
				return sum(gap) / len(gap) < low + (high - low) * 0.4
			for points, digits, score in _numbers(hits, spaces, empty):
				if points > found.get(digits, (0,))[0]:
					found[digits] = (points, digits, score, number)
		if any(entry[2] >= SURE for entry in found.values()):
			break
	return sorted(found.values(), reverse=True)


def _numbers(hits, spaces, empty):
	"""Chains of digits built like a signature: 1-3 digits, a comma's space, 3 digits. -> [(points, digits, mean score)]"""
	chains = []  # per hit: {(digits before the comma, after it or None): [(points, sum of scores, digits), ...]}
	numbers = []
	for start, end, y, score, name in hits:
		points = (score - DIGIT_MATCH + 0.03) * (end - start)  # by width, or two thin ones would beat a round 0
		mine = {(1, None): [(points, score, name)]} if FIRST_DIGIT[0] <= start <= FIRST_DIGIT[1] and name != "0" else {}
		for (_, other_end, other_y, _, _), states in zip(hits, chains):
			space = start - other_end
			if space < spaces[0][0] or space > spaces[1][1] or abs(other_y - y) > 2:
				continue
			if space > 7 and not empty(other_end, start, min(y, other_y)):
				continue  # a digit was skipped
			for (before, after), sofar in states.items():
				following = []
				if spaces[0][0] <= space <= spaces[0][1]:
					following.append((before + 1, None) if after is None else (before, after + 1))
				if after is None and spaces[1][0] <= space <= spaces[1][1]:
					following.append((before, 1))
				for state in following:
					if state[0] <= 3 and (state[1] or 0) <= 3:
						mine.setdefault(state, []).extend((p + points, s + score, text + name) for p, s, text in sofar)
		for state, options in mine.items():
			mine[state] = sorted(options, reverse=True)[:KEEP]
			if state[1] == 3:
				numbers += [(p, text, s / len(text)) for p, s, text in mine[state]]
		chains.append(mine)
	return numbers


def read_signature(image, known=lambda number: True, before=None):
	"""(number, score, (x, y, size) of its pin, style) of the best signature marker in a picture of the game, or None.
	`known` settles close calls: of the likely readings, the likeliest that is a signature at all. `before`: (size, style)
	of the marker when it was read last: only that is looked for, which is several times faster."""
	low, high = (max(PIN_SIZES[0], before[0] - 3), before[0] + 3) if before else PIN_SIZES
	for score, x, y, size in find_pins(image, (low, high))[:4]:
		numbers = read_digits(image, x, y, size, before[1] if before else None)
		likely = [(likeness, int(digits), style) for _, digits, likeness, style in numbers
			if len(digits) == len(numbers[0][1]) and likeness >= numbers[0][2] - CLOSE and known(int(digits))]
		likely.sort(reverse=True)
		if likely and (len(likely) == 1 or likely[0][0] - likely[1][0] >= UNSURE):
			return likely[0][1], min(score, likely[0][0]), (x, y, size), likely[0][2]
	return None
