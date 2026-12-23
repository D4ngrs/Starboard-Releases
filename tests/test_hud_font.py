"""The HUD font export: glyph outlines from the game's Flash font library (DefineFont3) as SVG paths."""
import struct
import sys
import zlib
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import hud_font  # noqa: E402


class BitWriter:
	def __init__(self):
		self.bits = []

	def ub(self, value, n):
		self.bits += [(value >> (n - 1 - i)) & 1 for i in range(n)]

	def sb(self, value, n):
		self.ub(value & ((1 << n) - 1), n)

	def bytes(self):
		bits = self.bits + [0] * (-len(self.bits) % 8)
		return bytes(int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8))


def square_shape(size=100):
	"""A glyph SHAPE: move to 0,0 with fill 1, four straight edges, end."""
	w = BitWriter()
	w.ub(1, 4)  # fill bits
	w.ub(0, 4)  # line bits
	w.ub(0, 1)  # style change record
	w.ub(0b00011, 5)  # fill0 + moveTo
	w.ub(1, 5)
	w.sb(0, 1)
	w.sb(0, 1)
	w.ub(1, 1)  # fill0 = 1
	for dx, dy in ((size, 0), (0, size), (-size, 0), (0, -size)):
		w.ub(1, 1)  # edge
		w.ub(1, 1)  # straight
		w.ub(10 - 2, 4)  # 10 bits per delta
		w.ub(1, 1)  # general line
		w.sb(dx, 10)
		w.sb(dy, 10)
	w.ub(0, 1)
	w.ub(0, 5)  # end
	return w.bytes()


def tiny_swf(name="Test Font", advance=500):
	shape = square_shape()
	name_bytes = name.encode("latin1")
	offsets = struct.pack("<HH", 4, 4 + len(shape))  # one glyph: offsets from the offset table's start
	body = struct.pack("<HBBB", 1, 0x80, 0, len(name_bytes)) + name_bytes + struct.pack("<H", 1) + offsets + shape
	body += bytes([ord("A")])  # code table
	body += struct.pack("<hhh", 900, 200, 0) + struct.pack("<h", advance)  # ascent, descent, leading, advances
	tag = struct.pack("<HI", (75 << 6) | 63, len(body)) + body
	rect = BitWriter()
	rect.ub(1, 5)
	rect.ub(0, 4)
	rest = rect.bytes() + struct.pack("<HH", 0, 1) + tag + struct.pack("<H", 0)
	return b"CWS\x0a" + struct.pack("<I", 8 + len(rest)) + zlib.compress(rest)


def test_fonts_reads_name_glyph_and_advance():
	glyphs, advances, em = hud_font.fonts(tiny_swf())["Test Font"]
	path = glyphs[65]
	assert path.startswith("M0 0")
	assert "L100 0" in path
	assert advances[65] == 500
	assert em == 20480


def test_export_picks_font_by_name():
	data = hud_font.export(tiny_swf(), "Test Font")
	assert data["em"] == 20480
	assert data["glyphs"]["A"][1] == 500
	with pytest.raises(KeyError):
		hud_font.export(tiny_swf(), "Other Font")
