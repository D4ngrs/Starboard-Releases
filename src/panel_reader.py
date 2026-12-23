"""Reads the SCAN RESULTS panel of the mining HUD: a rock's name, mass, resistance and instability.

The panel sits somewhere else in every ship, and leans a little. Its three labels stay the same, so they are found
first, by their drawn shape; the values stand to their right. Only Pillow, like screen_reader.py.
"""
import random
import re
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from src.screen_reader import Pattern, _arc, dot, window
from src.signatures import SHIP

ROUGH = 9  # px: the capitals' height in the picture that is searched
POINTS = 42  # compared per side: that many on the letters, that many beside them
LABELS = ("MASS:", "RESISTANCE:", "INSTABILITY:")


def _letter(char):
	"""A capital as lines in a box from (0, 0) to (1, 1): square with round corners, the I with feet."""
	r = 0.2
	left, right = [(0, 1 - r), (0, r)], [(1, r), (1, 1 - r)]
	top, bottom = _arc(r, r, r, r, 180, 270) + _arc(1 - r, r, r, r, 270, 360), _arc(1 - r, 1 - r, r, r, 0, 90) + _arc(r, 1 - r, r, r, 90, 180)
	return {
		"A": [[(0, 1), (0.5, 0), (1, 1)], [(0.2, 0.68), (0.8, 0.68)]],
		"B": [[(0, 1), (0, 0), (0.75, 0)] + _arc(0.72, 0.24, 0.22, 0.24, 270, 450) + [(0, 0.48)], [(0.7, 0.48)] + _arc(0.74, 0.74, 0.26, 0.26, 270, 450) + [(0, 1)]],
		"C": [[(1, 0.25)] + top[::-1] + left[::-1] + bottom[::-1] + [(1, 0.75)]],
		"D": [[(0, 0), (0.7, 0)] + _arc(1 - 0.3, 0.3, 0.3, 0.3, 270, 360) + _arc(0.7, 0.7, 0.3, 0.3, 0, 90) + [(0, 1), (0, 0)]],
		"E": [[(1, 0), (0, 0), (0, 1), (1, 1)], [(0, 0.48), (0.85, 0.48)]],
		"F": [[(1, 0), (0, 0), (0, 1)], [(0, 0.5), (0.85, 0.5)]],
		"G": [[(1, 0.25)] + top[::-1] + left[::-1] + bottom[::-1] + [(1, 0.52), (0.55, 0.52)]],
		"H": [[(0, 0), (0, 1)], [(1, 0), (1, 1)], [(0, 0.5), (1, 0.5)]],
		"I": [[(0, 0), (1, 0)], [(0.5, 0), (0.5, 1)], [(0, 1), (1, 1)]],
		"L": [[(0, 0), (0, 1), (1, 1)]],
		"M": [[(0, 1), (0, 0), (0.5, 0.55), (1, 0), (1, 1)]],
		"N": [[(0, 1), (0, 0), (1, 1), (1, 0)]],
		"O": [top + right + bottom + [(0, r)]],
		"P": [[(0, 1), (0, 0), (0.72, 0)] + _arc(0.72, 0.29, 0.28, 0.29, 270, 450) + [(0, 0.58)]],
		"Q": [top + right + bottom + [(0, r)], [(0.6, 0.7), (1, 1.1)]],
		"R": [[(0, 1), (0, 0), (0.72, 0)] + _arc(0.72, 0.28, 0.28, 0.28, 270, 450) + [(0, 0.56)], [(0.55, 0.56), (1, 1)]],
		"S": [[(0.98, 0.22)] + top[::-1] + _arc(r, 0.27, r, 0.2, 180, 90) + _arc(1 - r, 0.7, r, 0.23, 270, 360) + bottom + [(0.02, 0.78)]],
		"T": [[(0, 0), (1, 0)], [(0.5, 0), (0.5, 1)]],
		"U": [[(0, 0)] + left[:1] + bottom[::-1] + [(1, 0)]],
		"V": [[(0, 0), (0.5, 1), (1, 0)]],
		"W": [[(0, 0), (0.22, 1), (0.5, 0.3), (0.78, 1), (1, 0)]],
		"X": [[(0, 0), (1, 1)], [(1, 0), (0, 1)]],
		"Y": [[(0, 0), (0.5, 0.55), (1, 0)], [(0.5, 0.55), (0.5, 1)]],
		"Z": [[(0, 0), (1, 0), (0, 1), (1, 1)]],
		"-": [[(0, 0.52), (1, 0.52)]],
		":": [[(0, 0.35), (0, 0.4)], [(0, 0.9), (0, 0.95)]],
		"(": [[(1, -0.1), (0, 0.1), (0, 0.9), (1, 1.1)]],
		")": [[(0, -0.1), (1, 0.1), (1, 0.9), (0, 1.1)]],
	}[char]


class Letters:
	"""How a part of the HUD writes: the letters' widths, the space between them and the stroke, by a capital's height,
	and how soft they look at FINE px."""

	def __init__(self, widths, width, gap, pen, blur):
		self.widths, self.width, self.gap, self.pen, self.blur = widths, width, gap, pen, blur


# The scan results are in Blender Pro Bold, measured 2026-12-23. The flight HUD's fuel lines are narrower: with the
# panel's letters they were lost in 23 of 184 pictures.
PANEL = Letters({"A": 0.9, "D": 0.74, "E": 0.63, "F": 0.63, "G": 0.78, "I": 0.31, "K": 0.76, "L": 0.62, "M": 0.86, "O": 0.76, "Q": 0.76, "R": 0.74, "S": 0.74,
	"V": 0.87, "W": 1.18, "X": 0.83, "Y": 0.83, "Z": 0.66, "-": 0.37, ":": 0.21, "(": 0.39, ")": 0.39, " ": 0.2}, 0.72, 0.2, 0.22, 0.8)
FLIGHT = Letters({"E": 0.62, "F": 0.62, "-": 0.45, "L": 0.6}, 0.68, 0.14, 0.19, 0.6)


@lru_cache(maxsize=None)
def word(text, height, stretch=1.0, pen=None, letters=PANEL):
	"""The text as a greyscale picture, `height` px high plus one empty pixel all round."""
	k = 8
	unit = height * k
	widths = [letters.widths.get(char, letters.width) * unit * stretch for char in text]
	gap = letters.gap * unit * stretch
	image = Image.new("L", (round(sum(widths) + gap * (len(text) - 1)) + 2 * k, unit + 2 * k), 0)
	draw = ImageDraw.Draw(image)
	stroke, x = (pen or letters.pen) * unit, k
	for char, width in zip(text, widths):
		for line in _letter(char) if char != " " else []:
			points = [(x + stroke / 2 + px * max(0, width - stroke), k + stroke / 2 + py * (unit - stroke)) for px, py in line]
			draw.line(points, fill=255, width=round(stroke), joint="curve")
			for px, py in (points[0], points[-1]):
				draw.ellipse([px - stroke / 2, py - stroke / 2, px + stroke / 2, py + stroke / 2], fill=255)
		x += width + gap
	return image.resize((round(image.width / k), height + 2), Image.BOX)


@lru_cache(maxsize=None)
def _points(text, stretch, letters):
	"""([(x, y)] on the letters, [(x, y)] right beside them, width) of the word at ROUGH px."""
	picture = word(text, ROUGH, stretch, letters=letters)
	near = picture.filter(ImageFilter.MaxFilter(3))
	on, off = [], []
	for y in range(picture.height):
		for x in range(picture.width):
			value = picture.getpixel((x, y))
			if value > 215:
				on.append((x, y))
			elif value < 30 and near.getpixel((x, y)) > 150:
				off.append((x, y))
	pick = random.Random(7)
	return pick.sample(on, min(POINTS, len(on))), pick.sample(off, min(POINTS, len(off))), picture.size


def bright_channel(image):
	"""The labels' colour changes with the ship; none is blue."""
	red, green, _ = image.split()
	return ImageChops.lighter(red, green)


def _counts(layers):
	"""How often each pixel is set in the layers, one number per picture with one bit per pixel: added up like on paper,
	bit by bit, so thousands of pixels go in one step. -> the counts' binary digits, lowest first."""
	columns, digits = [list(layers)], []
	for column in columns:
		while len(column) > 1:
			one, two = column.pop(), column.pop()
			three = column.pop() if column else 0
			both = one ^ two
			carry = one & two | three & both
			column.insert(0, both ^ three)
			if column is columns[-1]:
				columns.append([])
			columns[len(digits) + 1].append(carry)
		digits.append(column[0] if column else 0)
	return digits


def find_word(channel, text, caps, stretches, most=20, letters=PANEL):
	"""Rough places of a word, best first: [(share of points that fit, x, y, cap height, stretch)]. All places are
	compared at once, one point after the other."""
	found = []
	for cap in caps:
		scale = ROUGH / cap
		small = channel.resize((round(channel.width * scale) // 8 * 8, round(channel.height * scale)), Image.BOX if scale < 0.75 else Image.BILINEAR)
		around = small.filter(ImageFilter.BoxBlur(5))
		bright = ImageChops.subtract(small, around).point([0] * 8 + [255] * 248)
		width, height = small.size
		size = width * height
		every = (1 << size) - 1
		light = int.from_bytes(bright.convert("1", dither=Image.NONE).tobytes(), "big")  # the first pixel is the highest bit
		dark = light ^ every
		for stretch in stretches:
			on, off, (w, h) = _points(text, stretch, letters)
			if width <= w or height <= h:
				continue
			digits = _counts([(layer << y * width + x) & every for layer, points in ((light, on), (dark, off)) for x, y in points])
			inside = int(("1" * (width - w) + "0" * w) * (height - h) + "0" * (width * h), 2)
			for _ in range(3):
				best, places = 0, inside
				for number in range(len(digits) - 1, -1, -1):
					higher = places & digits[number]
					if higher:
						best, places = best | 1 << number, higher
				if best < (len(on) + len(off)) * 0.68:
					break
				y, x = divmod(size - places.bit_length(), width)
				found.append((best / (len(on) + len(off)), x / scale, y / scale, cap, stretch))
				left, right = max(0, x - 8), min(width, x + 9)
				run = (1 << right - left) - 1 << width - right
				for row in range(max(0, y - 4), min(height, y + 5)):
					inside &= ~(run << (height - 1 - row) * width)
	return sorted(found, reverse=True)[:most]


FINE = 12  # px: the capitals' height when a place is looked at closely


@lru_cache(maxsize=None)
def _label(text, stretch, letters):
	return Pattern(word(text, FINE, stretch, letters=letters).filter(ImageFilter.GaussianBlur(letters.blur)), text)


class Label:
	"""One label in the picture: top left corner, cap height and stretch, how far it leans, how alike it is."""

	def __init__(self, channel, text, x, y, cap, stretch, lean=0.0, letters=PANEL):
		self.letters = letters
		self.text, self.x, self.y, self.cap, self.stretch, self.lean = text, x, y, cap, stretch, lean
		pattern = _label(text, stretch, letters)
		z = cap / FINE
		self.width = pattern.size[0] * z
		self.score = pattern.match(channel.transform(pattern.size, Image.AFFINE, (z, 0, x, lean * z, z, y), Image.BILINEAR).tobytes())


def _closer(channel, label, steps):
	"""Move and size a label until it fits no better."""
	for step in steps:
		while True:
			t, s = label, step
			options = [(t.x + dx * s, t.y + dy * s, t.cap, t.stretch, t.lean) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))]
			options += [(t.x, t.y - d * s * 0.2, t.cap + d * s * 0.4, t.stretch, t.lean) for d in (1, -1)]
			options += [(t.x, t.y, t.cap, round(t.stretch + d * 0.03, 2), t.lean) for d in (1, -1) if 0.7 < t.stretch + d * 0.03 < 1.25]
			options += [(t.x, t.y - d * 0.01 * t.width / 2, t.cap, t.stretch, round(t.lean + d * 0.01, 3)) for d in (1, -1) if abs(t.lean + d * 0.01) < 0.09]
			best = max((Label(channel, t.text, *option, t.letters) for option in options), key=lambda other: other.score)
			if best.score <= label.score + 0.002:
				break
			label = best
	return label


ALIKE = 0.5  # of the three labels, on average


def likely_places(channel, text, caps, stretches, most=20):
	"""find_word()'s places, best first by a quick look at each: on a busy screen the word itself was only 44th in the
	rough order (a tester's picture, 2026-12-23)."""
	ranked = []
	for _, x, y, cap, stretch in find_word(channel, text, caps, stretches, 200):
		step = cap / ROUGH
		best = max((Label(channel, text, x + dx * step, y + dy * step, cap, stretch) for dx in (-0.7, 0, 0.7) for dy in (-0.7, 0, 0.7)), key=lambda label: label.score)
		ranked.append((best.score, best.x, best.y, cap, stretch))
	return sorted(ranked, reverse=True)[:most]


def find_labels(channel, caps, stretches=(0.8, 0.9, 1)):
	"""The panel's three labels, or None."""
	best, places = None, []
	for _, x, y, cap, stretch in likely_places(channel, LABELS[1], caps, stretches):
		if any(abs(x - px) < 6 and abs(y - py) < 4 and abs(cap - pc) < 1.5 for px, py, pc in places):
			continue
		places.append((x, y, cap))
		middle = _closer(channel, Label(channel, LABELS[1], x, y, cap, stretch), (1, 0.5))
		if middle.score < 0.42:
			continue
		found = [middle]
		for text, side in ((LABELS[0], -1), (LABELS[2], 1)):
			tries = [Label(channel, text, middle.x + dx * middle.cap, middle.y + side * space / 10 * middle.cap, middle.cap, middle.stretch, middle.lean)
				for space in range(14, 27) for dx in (-0.3, -0.15, 0, 0.15, 0.3)]
			found.append(_closer(channel, max(tries, key=lambda label: label.score), (0.5,)))
		up, down = middle.y - found[1].y, found[2].y - middle.y
		score = sum(label.score for label in found) / 3
		if score >= ALIKE and abs(up - down) < 0.3 * middle.cap and (best is None or score > best[0]):
			best = (score, [found[1], middle, found[2]])
	return best and best[1]


# ---- Values ----

TALL = 17  # px: the digits' height in the enlarged row
LIKE_DIGIT = 0.6
VALUE_STYLES = ((12, 3.6), (13, 4.2), (14, 4.8))  # width, stroke
SOFT_STYLES = ((12, 3.6), (13, 4.2))  # the same for small text, which the screen itself blurs
FORMS = {"MASS:": r"\d{1,6}", "RESISTANCE:": r"\d{1,3}%", "INSTABILITY:": r"\d{1,4}\.\d\d"}
REACH = 25  # cap heights from a label's left edge to the end of its row
MARGIN = 7  # px above and below: a value can sit a little higher than its label


def _glyph(char):
	"""A character of the values as lines in a box: square with round corners; a slash in the zero."""
	r = 0.26
	ring = _arc(r, 0.2, r, 0.2, 180, 270) + _arc(1 - r, 0.2, r, 0.2, 270, 360) + _arc(1 - r, 0.8, r, 0.2, 0, 90) + _arc(r, 0.8, r, 0.2, 90, 180) + [(0, 0.2)]
	six = [[(0.95, 0.16)] + _arc(1 - r, 0.2, r, 0.2, 340, 270) + _arc(r, 0.2, r, 0.2, 270, 180) + _arc(r, 0.8, r, 0.2, 180, 90) + _arc(1 - r, 0.8, r, 0.2, 90, 0)
		+ _arc(1 - r, 0.57, r, 0.17, 0, -90) + [(0, 0.4)]]
	return {
		"0": [ring, [(0.68, 0.2), (0.32, 0.8)]],
		"1": [[(0.05, 0.2), (0.6, 0), (0.6, 1)]],
		"2": [[(0, 0.22)] + _arc(r, 0.2, r, 0.2, 190, 270) + _arc(1 - r, 0.22, r, 0.22, 270, 380) + [(0.9, 0.45), (0, 1), (1, 1)]],
		"3": [[(0, 0.18)] + _arc(r, 0.2, r, 0.2, 200, 270) + _arc(1 - r, 0.24, r, 0.24, 270, 450) + [(0.35, 0.48), (0.74, 0.48)] + _arc(1 - r, 0.74, r, 0.26, 270, 450)
			+ _arc(r, 0.8, r, 0.2, 90, 160)],
		"4": [[(0.6, 0), (0, 0.74), (1, 0.74)], [(0.72, 0.42), (0.72, 1)]],
		"5": [[(0.95, 0), (0.06, 0), (0.04, 0.42), (0.7, 0.42)] + _arc(1 - r, 0.71, r, 0.29, 270, 450) + _arc(r, 0.8, r, 0.2, 90, 160)],
		"6": six,
		"7": [[(0, 0), (1, 0), (0.35, 1)]],
		"8": [ring, [(0.05, 0.48), (0.95, 0.48)]],
		"O": [ring],  # some ships write the zero without the slash
		"9": [[(1 - x, 1 - y) for x, y in six[0]]],
	}[char]


def _drawn(char, width, stroke, blur=0.9):
	k = 8
	image = Image.new("L", ((width + 2) * k, (TALL + 2) * k), 0)
	draw = ImageDraw.Draw(image)
	pen, right, low = round(stroke * k), (width + 1) * k, (TALL + 1) * k
	if char == "%":
		thin, ring = round(pen * 0.7), 0.47 * TALL * k
		draw.line([(right - ring * 0.55, k + pen * 0.3), (k + ring * 0.55, low - pen * 0.3)], fill=255, width=thin)
		draw.ellipse([k, k, k + ring, k + ring], outline=255, width=thin)
		draw.ellipse([right - ring, low - ring, right, low], outline=255, width=thin)
	else:
		for number, line in enumerate(_glyph(char)):
			points = [(k + pen / 2 + x * (width * k - pen), k + pen / 2 + y * (TALL * k - pen)) for x, y in line]
			thick = round(pen * 0.8) if char == "0" and number else pen
			draw.line(points, fill=255, width=thick, joint="curve")
			for x, y in (points[0], points[-1]):
				draw.ellipse([x - thick / 2, y - thick / 2, x + thick / 2, y + thick / 2], fill=255)
	return Pattern(image.resize((width + 2, TALL + 2), Image.BOX).filter(ImageFilter.GaussianBlur(blur)), "0" if char == "O" else char)


@lru_cache(maxsize=None)
def value_patterns(soft=False):
	styles = [(style, 1.6) for style in SOFT_STYLES] if soft else [(style, 0.9) for style in VALUE_STYLES]
	return [[_drawn(char, width - 4 if char == "1" else width + 6 if char == "%" else width, stroke, blur) for char in "0123456789O%"]
		for (width, stroke), blur in styles]


class Row:
	"""The enlarged row of a label, and how alike its windows are to a pattern."""

	def __init__(self, channel, label, size):
		z = label.cap / TALL * size
		start = label.x + label.width + 0.2 * label.cap
		self.w, self.h = round((label.x + REACH * label.cap - start) / z), TALL + 2 + 2 * MARGIN
		top = label.y + label.lean * (start - label.x) + label.cap / FINE - (MARGIN + 1) * z  # the drawn label has an empty pixel on top
		self.picture = channel.transform((self.w, self.h), Image.AFFINE, (z, 0, start, label.lean * z, z, top), Image.BICUBIC)
		self.data = self.picture.tobytes()
		self.windows = {}

	def likeness(self, pattern, x, y):
		pw, ph = pattern.size
		key = (x, y, pw)
		if key not in self.windows:
			part = window(self.data, self.w, x, y, pw, ph)
			total = sum(part)
			spread = dot(part, part) - total * total / len(part)
			self.windows[key] = (part, spread ** 0.5 if spread > len(part) * 80 else 0)
		part, spread = self.windows[key]
		return dot(pattern.values, part) / spread if spread else 0.0

	def inked(self, pw, line):
		"""Which windows of this width hold strong enough strokes for a digit: most of the row is empty."""
		spreads = []
		for x in range(self.w - pw + 1):
			part = window(self.data, self.w, x, line, pw, TALL + 2)
			total = sum(part)
			spreads.append(dot(part, part) - total * total / len(part))
		least = max(spreads, default=0) * INK
		return [spread >= least for spread in spreads]

	def line(self, patterns):
		"""The height the value stands at: where the most windows look like a digit."""
		marks = []
		for y in range(0, 2 * MARGIN + 1, 2):
			best = sorted((max(self.likeness(pattern, x, y) for pattern in patterns) for x in range(0, self.w - 16, 3)), reverse=True)
			marks.append((sum(best[:3]), y))
		return max(marks)[1]


INK = 0.08  # of the strongest window's variance: a digit's is never far below it

SIZES = (0.76, 0.88, 1, 1.12)  # of the digits, by the label's capitals: that differs by ship


def _rough_value(channel, label, size, styles):
	"""(row, points, text, [(start, end, y) of each character]) of the likeliest value right of a label, or None."""
	row, best = Row(channel, label, size), None
	line = row.line([value_patterns()[1][int(char)] for char in "02357"])
	inked = {}
	for style in styles:
		hits = []
		for pattern in style:
			pw = pattern.size[0]
			if pw not in inked:
				inked[pw] = row.inked(pw, line)
			scores = [max((row.likeness(pattern, x, y), y) for y in range(max(0, line - 2), min(2 * MARGIN, line + 2) + 1)) if ink else (0, 0)
				for x, ink in enumerate(inked[pw])]
			for x, (score, y) in enumerate(scores):
				if score >= LIKE_DIGIT and score == max(scores[max(0, x - 2):x + 3])[0]:
					hits.append((x + 1, x + pw - 1, y, score, pattern.name))
		hits.sort()
		for points, text, places in _chains(hits, row.data, row.w):
			if (best is None or points > best[0]) and re.fullmatch(FORMS[label.text], text):
				best = (points, text, places)
	return best and (row, *best)


def read_values(channel, labels, sizes=SIZES):
	"""(size, [value of each label]): a value is (text, mean score, how much less alike the runner-up of its least sure
	character is) or None. The size is the one at which the rows read best; it stays the same in a ship."""
	if len(sizes) > 1:
		def reads(size):
			return sum(value[1] if value else 0 for value in (_rough_value(channel, label, size, value_patterns()[1:2]) for label in labels))
		sizes = (max(sizes, key=reads),)
	rough = [_rough_value(channel, label, sizes[0], value_patterns()) for label in labels]
	return sizes[0], [value and _closely(value[0], value[2], value[3]) for value in rough]


def _closely(row, text, places):
	"""Compare every character again, to a third of a pixel and with all drawn widths: 0, 6, 8 and 9 differ by little."""
	digits = [char for char in text if char != "."]
	sharpest = None
	for style in (*value_patterns(), *value_patterns(soft=True)):
		for zoom in (0.93, 1, 1.07):
			read = []
			for char, (start, end, y) in zip(digits, places):
				scores, parts = {char: 0}, {}
				# The 1 is narrower: beside the others it would win on the middle of a wide digit.
				for pattern in ([style[-1]] if char == "%" else [style[1]] if char == "1" else [style[0], *style[2:-1]]):
					pw, ph = pattern.size
					left, top = (start + end - pw * zoom) / 2, y + (ph - ph * zoom) / 2
					for dx in (-0.7, 0, 0.7):
						for dy in (-0.7, 0, 0.7):
							if (pw, dx, dy) not in parts:
								part = row.picture.transform((pw, ph), Image.AFFINE, (zoom, 0, left + dx, 0, zoom, top + dy), Image.BICUBIC).tobytes()
								total = sum(part)
								spread = dot(part, part) - total * total / len(part)
								parts[pw, dx, dy] = part, spread ** 0.5 if spread > len(part) * 30 else 0
							part, spread = parts[pw, dx, dy]
							if spread:
								scores[pattern.name] = max(scores.get(pattern.name, 0), dot(pattern.values, part) / spread)
				order = sorted(((score, name) for name, score in scores.items()), reverse=True)
				read.append((order[0][1], order[0][0], order[0][0] - order[1][0] if len(order) > 1 else 1))
			total = sum(score for _, score, _ in read)
			if sharpest is None or total > sharpest[0]:
				sharpest = (total, read)
	read = iter(sharpest[1])
	return ("".join(char if char == "." else next(read)[0] for char in text), sharpest[0] / len(digits), min(part[2] for part in sharpest[1]))


def _chains(hits, data, w):
	"""Neighbouring characters as texts; a wider space with something at its foot is a decimal point."""
	chains, texts = [], []

	def light(x1, x2, y1, y2):
		rows = [data[row * w + max(0, x1):row * w + min(w, x2)] for row in range(y1, y2)]
		return sum(map(sum, rows)) / max(1, sum(map(len, rows)))
	for start, end, y, score, name in hits:
		points = (score - LIKE_DIGIT + 0.05) * (end - start)
		mine = [(points, name, [(start, end, y)])]
		ink = light(start, end, y + 1, y + 1 + TALL)
		for (_, other_end, other_y, _, other), sofar in zip(hits, chains):
			space = start - other_end
			if not -2 <= space <= 11 or abs(other_y - y) > 2 or other == "%":
				continue
			joint = ""
			if space >= 5:
				high, low = light(other_end + 1, start - 1, y + 3, y + 11), light(other_end + 1, start - 1, y + TALL - 3, y + TALL + 1)
				if low < high + (ink - high) * 0.25 or name == "%":
					continue
				joint = "."
			mine += [(p + points, text + joint + name, places + [(start, end, y)]) for p, text, places in sofar]
		mine = sorted(mine, reverse=True)[:6]
		chains.append(mine)
		texts += mine
	return texts


# ---- The rock's name, and all together ----

MINERALS = [name for name, _, _ in SHIP]
RAW_FIRST = {"Ice": "RAW ICE", "Silicon": "RAW SILICON"}  # the others are written NAME (ORE) or NAME (RAW)
SURE_NAME = 0.6  # at 0.55 long names on small screens were read as "Tin"
NAME_AHEAD = 0.05  # before the next likely name
SURE_VALUE = 0.8
VALUE_AHEAD = 0.01
CAPS = [0.0085 * 1.08 ** step for step in range(-2, 9)]  # of the picture's height


def read_name(channel, labels):
	"""The mineral in the line above MASS, or None. Compared with every name there is, brackets included: the line goes
	on with (ORE) or (RAW)."""
	first, second, _ = labels
	step = second.y - first.y
	scores = []
	for name in MINERALS:
		text = RAW_FIRST.get(name) or name.upper() + " ("
		best = max((Label(channel, text, first.x + dx * first.cap, first.y - step * space, first.cap * size, first.stretch, first.lean)
			for dx in (-0.2, 0, 0.2) for space in (0.95, 1, 1.05, 1.1, 1.15, 1.2) for size in (0.93, 1)), key=lambda label: label.score)
		scores.append((_closer(channel, best, (0.5,)).score if best.score > 0.3 else best.score, name))
	scores.sort(reverse=True)
	(best, name), (second, other) = scores[:2]
	# RAW ICE also fits the start of RAW SILICON, never the other way round: there the longer one may win by less.
	ahead = 0.02 if name == "Silicon" and other == "Ice" else NAME_AHEAD
	return name if best >= SURE_NAME and best - second >= ahead else None


def read_panel(image, height, size=None, caps=CAPS, stretches=(0.8, 0.9, 1)):
	"""{"name", "mass", "resistance", "instability", "labels", "size"} of the panel in a part of the game's picture, or
	None without a panel. `height`: of the whole picture. A value that isn't sure is None. `size`: from an earlier
	reading in the same ship."""
	labels = find_labels(bright_channel(image), [cap * height for cap in caps], stretches) \
		or find_labels(image.convert("L"), [cap * height for cap in caps], stretches)
	if not labels:
		return None
	grey = image.convert("L")
	size, values = read_values(grey, labels, (size,) if size else SIZES)
	mass, resistance, instability = [value[0] if value and value[1] >= SURE_VALUE and value[2] >= VALUE_AHEAD else None for value in values]
	return {
		"name": read_name(bright_channel(image), labels) or read_name(grey, labels),
		"mass": mass and int(mass),
		"resistance": resistance and int(resistance[:-1]),
		"instability": instability and float(instability),
		"labels": labels, "size": size,
	}
