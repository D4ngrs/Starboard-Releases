"""The licences that go into the installed app (resources/licenses): the Star Citizen SDK's, whose interface files
Starboard uses, and those of the Python packages in the bundle. Electron and Chromium bring their own."""
import importlib.metadata as metadata
import re
import shutil
import sys
from pathlib import Path

BUILD_ONLY = {"grpcio-tools", "pytest"}  # in requirements.txt, not in the bundle


def _key(name):
	return re.sub(r"[-_.]+", "-", name).lower()


def bundled_packages(root):
	"""The packages of requirements.txt and everything they need, installed here."""
	names = re.findall(r"(?m)^[A-Za-z0-9_.-]+", (Path(root) / "requirements.txt").read_text(encoding="utf-8"))
	todo = [name for name in names if _key(name) not in BUILD_ONLY]
	found = {}
	while todo:
		name = todo.pop()
		if _key(name) in found:
			continue
		try:
			package = metadata.distribution(name)
		except metadata.PackageNotFoundError:
			continue  # only for another system
		found[_key(name)] = package
		todo += [re.match(r"[A-Za-z0-9_.-]+", need).group(0) for need in package.requires or [] if "extra ==" not in need]
	# Used by the generated telemetry code, asked for by grpcio-tools only.
	found.setdefault("protobuf", metadata.distribution("protobuf"))
	return [found[key] for key in sorted(found)]


def write(root, target):
	root, target = Path(root), Path(target)
	target.mkdir(parents=True, exist_ok=True)
	shutil.copyfile(root / "LICENSE", target / "Starboard LICENSE.txt")
	shutil.copyfile(root / "proto" / "LICENSE", target / "Star Citizen SDK LICENSE.txt")
	shutil.copyfile(root / "proto" / "NOTICE", target / "Star Citizen SDK NOTICE.txt")
	parts = [f"== Python {sys.version.split()[0]}\n\n" + (Path(sys.base_prefix) / "LICENSE.txt").read_text(encoding="utf-8")]
	for package in bundled_packages(root):
		texts = [file.locate().read_text(encoding="utf-8", errors="replace") for file in package.files or []
			if re.search(r"licen[cs]e|notice|copying", file.name, re.I) and file.suffix not in (".py", ".pyc")]
		if not texts:
			raise SystemExit(f"No licence file found for {package.metadata['Name']}")
		parts.append(f"== {package.metadata['Name'].lower()} {package.version}\n\n" + "\n\n".join(texts))
	(target / "Third-party licences.txt").write_text("\n\n\n".join(parts), encoding="utf-8")


if __name__ == "__main__":
	ROOT = Path(__file__).resolve().parents[1]
	write(ROOT, ROOT / "build" / "licenses")
