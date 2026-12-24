"""Puts the committed code into the public repository, as one commit without this repository's history.

	python scripts/publish_code.py "Starboard 0.5.0"          only shows what would change
	python scripts/publish_code.py "Starboard 0.5.0" --push   publishes it

What .gitattributes marks as export-ignore stays out. It stops when an email address that isn't meant to be public is in it.
"""
import io
import re
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "https://github.com/D4ngrs/Starboard-Releases.git"
AUTHOR = ("D4ngrs", "17515521+D4ngrs@users.noreply.github.com")
EMAIL = re.compile(rb"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z.]{2,}")
PNG = b"\x89PNG\r\n\x1a\n"
PUBLIC = {b"d4ngrs.starboard@gmail.com", AUTHOR[1].encode(), b"noreply@anthropic.com"}


def git(*args, cwd=ROOT):
	return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True).stdout


def readable(data):
	"""A file without a PNG's compressed pixels, whose random bytes can look like an address; its text fields stay."""
	if not data.startswith(PNG):
		return data
	kept, at = [], len(PNG)
	while at + 12 <= len(data):
		end = at + 12 + int.from_bytes(data[at:at + 4], "big")
		if data[at + 4:at + 8] != b"IDAT":
			kept.append(data[at:end])
		at = end
	return b"\n".join([*kept, data[at:]])


def private_emails(folder):
	found = []
	for path in folder.rglob("*"):
		if path.is_file() and ".git" not in path.relative_to(folder).parts and path.name != "package-lock.json":
			found += [path.relative_to(folder).as_posix() for mail in EMAIL.findall(readable(path.read_bytes())) if mail not in PUBLIC]
	return sorted(set(found))


def main(message, push):
	if git("status", "--porcelain").strip():
		raise SystemExit("Commit first")
	with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
		copy = Path(temp) / "public"
		git("clone", "--quiet", "--depth", "1", REPO, str(copy))
		git("rm", "-r", "--quiet", ".", cwd=copy)
		with tarfile.open(fileobj=io.BytesIO(git("archive", "HEAD"))) as archive:
			archive.extractall(copy, filter="data")
		if found := private_emails(copy):
			raise SystemExit(f"An email address is in: {', '.join(found)}")
		git("add", "-A", cwd=copy)
		print(git("diff", "--cached", "--stat", cwd=copy).decode())
		if push:
			git("-c", f"user.name={AUTHOR[0]}", "-c", f"user.email={AUTHOR[1]}", "commit", "--quiet", "-m", message, cwd=copy)
			git("push", "--quiet", "origin", "HEAD:main", cwd=copy)
			print("Published")


if __name__ == "__main__":
	main(sys.argv[1], "--push" in sys.argv)
