"""Copies the ship makers' logos from the official Fankit (robertsspaceindustries.com/fankit) to src/web/makers/, for
this PC only: git and the setup file leave them out.

	python scripts/maker_logos.py "Fankit_2025_11_19.zip"

Only scaled down and without their empty margins; the Fankit forbids any other change."""
import io
import sys
import zipfile
from pathlib import Path

from PIL import Image

TARGET = Path(__file__).resolve().parents[1] / "src" / "web" / "makers"
LOGOS = {
	"aegis": "AEGIS_DYNAMICS_WHITE", "anvil": "ANVIL_AEROSPACE_WHITE", "aopoa": "Aopoa_Logo_Main_Light", "argo": "Argo_Logo_Main_Light",
	"banu": "BANU_WHITE", "outland": "CONSOLIDATED_OUTLAND_WHITE", "crusader": "CRUSADER_INDUSTRIES_WHITE",
	"drake": "DRAKE_INTERPLANETARY_WHITE", "esperia": "ESPERIA_WHITE", "gatac": "Gatac_Logo_Main_Light",
	"kruger": "KRUGER_INTERGALACTIC_WHITE", "misc": "MISC_Logo_SecondaryMark_white", "mirai": "MISC_Mirai_Logo_IconMark",
	"origin": "ORIGIN_JUMPWORKS_WHITE", "rsi": "RSI_WHITE", "tumbril": "TUMBRIL_WHITE",
}


def main(kit):
	TARGET.mkdir(exist_ok=True)
	with zipfile.ZipFile(kit) as archive:
		names = [name for name in archive.namelist() if "/03_LOGOS/" in name and "__MACOSX" not in name]
		for maker, stem in LOGOS.items():
			source = next(name for name in names if Path(name).stem.startswith(stem))
			image = Image.open(io.BytesIO(archive.read(source))).convert("RGBA")
			image = image.crop(image.getchannel("A").getbbox())
			image.thumbnail((480, 260), Image.LANCZOS)
			image.save(TARGET / f"{maker}.png", optimize=True)
	print(f"{len(LOGOS)} logos in {TARGET}")


if __name__ == "__main__":
	main(sys.argv[1])
