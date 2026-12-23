"""The game's HUD font, from its Flash font library (Data/UI/Fonts/Shared/fonts_en.swf).

Star Citizen ships its UI fonts as DefineFont2/3 tags inside a compressed SWF, not as font files. This reads the
glyph outlines as SVG path data, so the overlay can draw text in the game's own font (Blender Pro Medium).
Blender Pro is a paid font: it is only ever taken from the player's own game files and never committed.
"""
import struct
import zlib


class Bits:
	def __init__(self, data, pos=0):
		self.data, self.pos, self.bit = data, pos, 0

	def ub(self, n):
		value = 0
		for _ in range(n):
			value = (value << 1) | ((self.data[self.pos] >> (7 - self.bit)) & 1)
			self.bit += 1
			if self.bit == 8:
				self.bit, self.pos = 0, self.pos + 1
		return value

	def sb(self, n):
		value = self.ub(n)
		return value - (1 << n) if n and value & (1 << (n - 1)) else value

	def align(self):
		if self.bit:
			self.bit, self.pos = 0, self.pos + 1


def shape_path(data, pos):
	"""A glyph SHAPE record list as SVG path data (M, L, Q in font units, y down)."""
	reader = Bits(data, pos)
	fill_bits, line_bits = reader.ub(4), reader.ub(4)
	x = y = 0
	out = []
	while True:
		if reader.ub(1) == 0:  # style change or end
			flags = reader.ub(5)
			if flags == 0 or flags & 16:  # end; new styles never occur in glyphs
				break
			if flags & 1:
				n = reader.ub(5)
				x, y = reader.sb(n), reader.sb(n)
				out.append(f"M{x} {y}")
			if flags & 2:
				reader.ub(fill_bits)
			if flags & 4:
				reader.ub(fill_bits)
			if flags & 8:
				reader.ub(line_bits)
		elif reader.ub(1):  # straight edge
			n = reader.ub(4) + 2
			if reader.ub(1):
				dx, dy = reader.sb(n), reader.sb(n)
			elif reader.ub(1):
				dx, dy = 0, reader.sb(n)
			else:
				dx, dy = reader.sb(n), 0
			x, y = x + dx, y + dy
			out.append(f"L{x} {y}")
		else:  # quadratic curve
			n = reader.ub(4) + 2
			cx, cy = x + reader.sb(n), y + reader.sb(n)
			x, y = cx + reader.sb(n), cy + reader.sb(n)
			out.append(f"Q{cx} {cy} {x} {y}")
	return "".join(out)


def tags(data):
	"""(code, body) for every tag of an uncompressed SWF."""
	header = Bits(data, 8)
	n = header.ub(5)
	header.ub(n * 4)
	header.align()
	pos = header.pos + 4  # frame rate, frame count
	while pos < len(data):
		code_len = struct.unpack_from("<H", data, pos)[0]
		pos += 2
		code, length = code_len >> 6, code_len & 63
		if length == 63:
			length = struct.unpack_from("<I", data, pos)[0]
			pos += 4
		if code == 0:
			return
		yield code, data[pos:pos + length]
		pos += length


def read_font(body, code):
	"""(name, glyphs {char code: path}, advances {char code: advance}, em) of a DefineFont2 (48) or 3 (75)."""
	flags = body[2]
	name_len = body[4]
	name = body[5:5 + name_len].rstrip(b"\0").decode("latin1")
	pos = 5 + name_len
	count = struct.unpack_from("<H", body, pos)[0]
	table = pos + 2
	wide_offsets, wide_codes = flags & 8, flags & 4
	size = 4 if wide_offsets else 2
	offsets = [struct.unpack_from("<I" if wide_offsets else "<H", body, table + i * size)[0] for i in range(count + 1)]
	paths = [shape_path(body, table + offsets[i]) for i in range(count)]
	pos = table + offsets[count]
	codes = []
	for _ in range(count):
		if wide_codes:
			codes.append(struct.unpack_from("<H", body, pos)[0])
			pos += 2
		else:
			codes.append(body[pos])
			pos += 1
	advances = {}
	if flags & 0x80:
		pos += 6  # ascent, descent, leading
		for char in codes:
			advances[char] = struct.unpack_from("<h", body, pos)[0]
			pos += 2
	em = 1024 * 20 if code == 75 else 1024  # DefineFont3 has 20x the resolution
	return name, dict(zip(codes, paths)), advances, em


def fonts(swf):
	"""{font name: (glyphs, advances, em)} for every font in a (compressed) SWF."""
	data = swf[:8] + zlib.decompress(swf[8:]) if swf[:1] == b"C" else swf
	found = {}
	for code, body in tags(data):
		if code in (48, 75):
			name, glyphs, advances, em = read_font(body, code)
			found.setdefault(name, (glyphs, advances, em))
	return found


def export(swf, name="Blender Pro Medium"):
	"""The font as {"em": int, "glyphs": {char: [svg path, advance]}}. KeyError when the SWF has no such font."""
	glyphs, advances, em = fonts(swf)[name]
	return {"em": em, "glyphs": {chr(char): [path, advances.get(char, em // 2)] for char, path in glyphs.items()}}
