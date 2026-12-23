"""Reads the symbols beside the flight HUD's stick cross: VTOL, for the ships whose telemetry doesn't send it.

A symbol that is off isn't there at all. So the two fuel lines below it are found first: they are always there, and say
where the symbols stand and how large they are, wherever the head and the ship move the HUD to.
In a frame the user drew, only the symbol itself is looked for: the other symbols come and go too (the ring is "coupled").
"""
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from src.panel_reader import FLIGHT, Label, _closer, find_word
from src.screen_reader import Pattern, window

AREA = (0.2, 0.25, 0.55, 0.8)  # where the fuel lines can be, as parts of the game's picture
CAPS = [0.0062 * 1.08 ** step for step in range(9)]  # of the picture's height
FUEL = ("H-FUEL", "Q-FUEL")
ALIKE = (0.48, 1.1)  # each fuel line, both together: the letters differ by ship maker
CLEAR = 1.35  # both together: no need to try other places
STEP = (1.35, 1.95)  # from one line to the next, in cap heights
PLACE = (2.1, -10.2)  # the symbols' middle from the first line's top left corner, in cap heights
SYMBOL, ROUGH = 24, 10  # px: compared at this size, and at the smaller one to find it anywhere
ON, OFF = 0.75, 0.65  # how alike the symbol is; in between nothing is said
ALONE_ON, ALONE_OFF = 0.82, 0.72  # the same in a frame the user drew
SIZES = [0.0106 * 1.13 ** step for step in range(8)]  # the symbol's there, of the picture's height


@lru_cache(maxsize=None)
def vtol_patterns():
	"""An engine seen from the side, with its thrust pointing down, in the two sizes that are compared."""
	k = 8
	image = Image.new("L", (SYMBOL * k, SYMBOL * k), 0)
	draw = ImageDraw.Draw(image)

	def shape(*points):
		draw.polygon([(x * k, y * k) for x, y in points], fill=255)
	shape((4, 1.5), (20, 1.5), (22, 9.5), (17, 6.2), (7, 6.2), (2, 9.5))
	shape((7.5, 10), (10.5, 10), (8.5, 13.5), (12, 15.3), (15.5, 13.5), (13.5, 10), (16.5, 10), (20.5, 18), (16.2, 14), (12, 22.5), (7.8, 14), (3.5, 18))
	return {px: Pattern(image.resize((px, px), Image.BOX).filter(ImageFilter.GaussianBlur(0.7 * px / SYMBOL)), "vtol") for px in (SYMBOL, ROUGH)}


def brightest(image):
	"""The HUD has a colour per ship maker: the brightest of the three channels shows them all."""
	red, green, blue = image.split()
	return ImageChops.lighter(ImageChops.lighter(red, green), blue)


def find_fuel(channel, caps, stretches=(0.98, 1.1, 1.24)):
	"""The first fuel line's Label, or None."""
	best, tried = None, []
	for _, x, y, cap, stretch in find_word(channel, FUEL[0], caps, stretches, letters=FLIGHT):
		if any(abs(x - px) < 5 and abs(y - py) < 4 and abs(cap - pc) < 1 for px, py, pc in tried):
			continue
		tried.append((x, y, cap))
		first = _closer(channel, Label(channel, FUEL[0], x, y, cap, stretch, letters=FLIGHT), (1, 0.5))
		if first.score < ALIKE[0]:
			continue
		second = max((Label(channel, FUEL[1], first.x + dx, first.y + space / 10 * first.cap, first.cap, first.stretch, first.lean, FLIGHT)
			for space in range(int(STEP[0] * 10), int(STEP[1] * 10) + 1) for dx in (-1, 0, 1)), key=lambda label: label.score)
		second = _closer(channel, second, (0.5,))
		if second.score >= ALIKE[0] and first.score + second.score >= ALIKE[1] and (best is None or first.score + second.score > best[0]):
			best = (first.score + second.score, first)
			if best[0] > CLEAR:
				break
	return best and best[1]


def symbol_score(channel, fuel):
	"""How alike the VTOL symbol is, at its best place in the column of symbols."""
	cap, best = fuel.cap, (0, 0, 0, 0)
	lean = fuel.lean  # the whole HUD leans with the head: px down per px to the right
	middle_x, middle_y = fuel.x + (PLACE[0] - lean * PLACE[1]) * cap, fuel.y + (PLACE[1] + lean * PLACE[0]) * cap
	pattern, small = vtol_patterns()[SYMBOL], vtol_patterns()[ROUGH]
	soft = channel.filter(ImageFilter.GaussianBlur(cap / ROUGH))

	def at(x, y, size):
		z = size / SYMBOL
		return pattern.match(channel.transform((SYMBOL, SYMBOL), Image.AFFINE, (z, -lean * z, x - (1 - lean) * size / 2, lean * z, z, y - (1 + lean) * size / 2), Image.BILINEAR).tobytes()), x, y, size
	rough = []
	for size in (1.75 * cap, 2 * cap, 2.25 * cap):
		z = size / ROUGH
		across, down = round(3 * cap / z), round(6.7 * cap / z)  # three symbols stand in two columns
		width, height = across + ROUGH, down + ROUGH
		column = soft.transform((width, height), Image.AFFINE, (z, -lean * z, middle_x - (width - lean * height) * z / 2, lean * z, z, middle_y - (height + lean * width) * z / 2), Image.BILINEAR).tobytes()
		for top in range(down + 1):
			for left in range(across + 1):
				right, low = (left - across / 2) * z, (top - down / 2) * z
				rough.append((small.match(window(column, width, left, top, ROUGH, ROUGH)), middle_x + right - lean * low, middle_y + low + lean * right, size))
	for _, x, y, size in sorted(rough, reverse=True)[:12]:
		for dx in (-1, 0, 1):
			for dy in (-1, 0, 1):
				best = max(best, at(x + dx * cap / 10, y + dy * cap / 10, size))
	_, x, y, size = best
	for dx in (-0.6, 0, 0.6):
		for dy in (-0.6, 0, 0.6):
			for zoom in (0.92, 1, 1.08):
				best = max(best, at(x + dx, y + dy, size * zoom))
	return best


def read_vtol(image, height, caps=CAPS):
	"""(True, False or None when it isn't clear, the first fuel line's Label), or None without the HUD in the picture.
	`height`: of the whole game picture."""
	channel = brightest(image)
	fuel = find_fuel(channel, [cap * height for cap in caps])
	if not fuel:
		return None
	score = symbol_score(channel, fuel)[0]
	return True if score >= ON else False if score <= OFF else None, fuel


def _soft(channel, zoom):
	"""Blurred as much as shrinking by `zoom` needs: thin lines would fall between the points otherwise."""
	return channel.filter(ImageFilter.GaussianBlur(0.5 * zoom)) if zoom > 1.3 else channel


def find_symbol(channel, sizes, patterns=None):
	"""A symbol's best (score, x, y, size) anywhere in the picture: its middle and its longer side. Usually VTOL's."""
	patterns = patterns or vtol_patterns()
	small_pattern, (w, h) = patterns[ROUGH], patterns[ROUGH].size
	rough, least = [], 0.5 if patterns is vtol_patterns() else 0.33  # letters blur at the small size
	for size in sizes:
		zoom = max(w, h) / size
		small = channel.resize((max(1, round(channel.width * zoom)), max(1, round(channel.height * zoom))), Image.BOX)
		data, width = small.tobytes(), small.width
		for top in range(small.height - h + 1):
			for left in range(width - w + 1):
				score = small_pattern.match(window(data, width, left, top, w, h))
				if score > least:
					rough.append((score, (left + w / 2) / zoom, (top + h / 2) / zoom, size))
	soft = {size: _soft(channel, size / max(patterns[SYMBOL].size)) for size in sizes}
	return max((_settle(soft[place[3]], patterns, *place) for place in sorted(rough, reverse=True)[:12]), default=(0, 0, 0, 0))


def _settle(channel, patterns, _, x, y, size):
	"""The exact place, size and lean near a rough one."""
	pattern, best = patterns[SYMBOL], (0, x, y, size, 0)
	longer = max(pattern.size)
	wide, high = (side / longer for side in pattern.size)
	cell = size / max(patterns[ROUGH].size)  # how exact the rough place is
	for reach, zoom, tilt in ((cell * 0.6, 0.08, 0.05), (cell * 0.3, 0.04, 0), (cell * 0.3, 0.04, 0.02), (cell * 0.12, 0.02, 0)):
		_, x, y, size, lean = best
		for dx in (-reach, 0, reach):
			for dy in (-reach, 0, reach):
				for s in (size * (1 - zoom), size, size * (1 + zoom)):
					for l in {lean - tilt, lean, lean + tilt}:
						z = s / longer
						piece = channel.transform(pattern.size, Image.AFFINE, (z, -l * z, x + dx - (wide - l * high) * s / 2, l * z, z, y + dy - (high + l * wide) * s / 2), Image.BILINEAR)
						best = max(best, (pattern.match(piece.tobytes()), x + dx, y + dy, s, l))
	return best[:4]


def read_frame(image, height, taught=None, size=None):
	"""For the frame the user drew: only the symbol itself counts, nothing else on the HUD.
	-> (True, False when it isn't there, None when it isn't clear, its (x, y, size) or None)
	`height`: of the whole game picture. taught: a symbol from learn(). size: where it was seen before, else any."""
	channel, near = brightest(image), size and [size * k for k in (0.92, 1, 1.08)]
	score, *place = find_symbol(channel, near or [part * height for part in SIZES])
	if taught and score < ALONE_ON:
		own = find_symbol(channel, near or [taught["size"] * height * k for k in (0.87, 1, 1.15)], taught_patterns(taught["pixels"], taught["width"]))
		score, *place = max((score, *place), own)
	return (True, tuple(place)) if score >= ALONE_ON else (False if score <= ALONE_OFF else None, None)


@lru_cache(maxsize=8)
def taught_patterns(pixels, width):
	data = bytes.fromhex(pixels)
	image = Image.frombytes("L", (width, len(data) // width), data)
	small = [max(4, round(side * ROUGH / SYMBOL)) for side in image.size]
	return {SYMBOL: Pattern(image, "taught"), ROUGH: Pattern(image.resize(small, Image.BOX), "taught")}


def learn(on, off, area):
	"""Learn a symbol from two pictures of the game. area: the frame around it in the first one, as parts of the picture.
	-> {"symbol": {"size", "width", "pixels"}, "place": (x, y) as parts} or {"problem": why not}"""
	box = [round(part * side) for part, side in zip(area, on.size * 2)]
	if box[2] - box[0] < 8 or box[3] - box[1] < 8:
		return {"problem": "small"}
	if max(box[2] - box[0], box[3] - box[1]) > on.height * 0.12:
		return {"problem": "large"}
	channel = brightest(on)
	piece = channel.crop(box)
	edge = sorted(piece.crop((0, 0, piece.width, 1)).tobytes() + piece.crop((0, piece.height - 1, piece.width, piece.height)).tobytes()
		+ piece.crop((0, 0, 1, piece.height)).tobytes() + piece.crop((piece.width - 1, 0, piece.width, piece.height)).tobytes())
	ground, light = edge[len(edge) // 2], sorted(piece.tobytes())[-max(4, piece.width * piece.height // 100)]
	if light - ground < 60 or edge[len(edge) * 9 // 10] > (ground + light) / 2:
		return {"problem": "faint"}  # not bright enough before what's behind it, or the frame cuts through something bright
	left, top, right, bottom = piece.point(lambda value: 255 if value > (ground + light) / 2 else 0).getbbox()
	x, y = box[0] + (left + right) / 2, box[1] + (top + bottom) / 2
	size = max(right - left, bottom - top) * 1.08 + 1
	if size < 10:
		return {"problem": "small"}
	if size > on.height * 0.06:
		return {"problem": "large"}
	sides = [side * 1.08 + 1 for side in (right - left, bottom - top)]
	points = min(SYMBOL * 2, SYMBOL * (size / min(sides)) ** 0.5)  # as many in all as a square symbol has
	width, high = (max(10, round(points * side / size)) for side in sides)
	z, low = size / max(width, high), ground + (light - ground) * 0.2
	symbol = _soft(channel, z).transform((width, high), Image.AFFINE, (z, 0, x - width * z / 2, 0, z, y - high * z / 2), Image.BICUBIC).point(
		lambda value: max(0, min(255, round((value - low) / (light - low) * 255))))
	taught = {"size": round(size / on.height, 5), "width": width, "pixels": symbol.tobytes().hex()}

	def seen(picture):
		"""The best match around the same place: the HUD moves between two pictures."""
		reach = 0.07 * picture.height
		px, py, s = x / on.width * picture.width, y / on.height * picture.height, size / on.height * picture.height
		around = brightest(picture).crop([int(v) for v in (max(0, px - reach), max(0, py - reach), min(picture.width, px + reach), min(picture.height, py + reach))])
		return find_symbol(around, [s * k for k in (0.87, 1, 1.15)], taught_patterns(taught["pixels"], width))[0]
	if seen(on) < ALONE_ON + 0.05:
		return {"problem": "faint"}
	if seen(off) > ALONE_OFF:
		return {"problem": "same"}  # it's in the second picture too, or something much like it
	return {"symbol": taught, "place": (x / on.width, y / on.height)}
