import struct
import sys
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import publish_code

MAIL = b"someone" + b"@" + b"example.org"


def png(*chunks):
	return publish_code.PNG + b"".join(struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data)) for kind, data in chunks)


def test_finds_private_addresses(tmp_path):
	(tmp_path / "a.txt").write_bytes(b"by " + MAIL)
	(tmp_path / "b.txt").write_bytes(b"by d4ngrs.starboard@gmail.com")
	(tmp_path / "text.png").write_bytes(png((b"tEXt", b"Author\0" + MAIL), (b"IDAT", b"x"), (b"IEND", b"")))
	(tmp_path / "after.png").write_bytes(png((b"IDAT", b"x"), (b"IEND", b"")) + MAIL)
	assert publish_code.private_emails(tmp_path) == ["a.txt", "after.png", "text.png"]


def test_pixels_are_not_text(tmp_path):
	(tmp_path / "noise.png").write_bytes(png((b"IDAT", b"\0U" + b"@v.xo\1"), (b"IEND", b"")))
	assert publish_code.private_emails(tmp_path) == []
