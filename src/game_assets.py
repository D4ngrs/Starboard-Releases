"""The game's own icons, visor panel parts and HUD font, read from the user's Star Citizen install (Data.p4k), and
finding that install. Used by the app's setup (spec 2026-12-21-desktop-app-design.md) and by
scripts/extract_icons.py. The files belong to the game, so they are never committed or bundled: they go to
app_paths.assets_dir() (src/web/sc-icons/ in the repo, git-ignored).

Data.p4k is a ZIP64 archive whose files are zstd-compressed (method 100); only the central directory and the
~40 wanted entries are read, so this takes a few seconds even though the archive is 150+ GB.
"""
import json
import os
import re
import struct
import sys
from pathlib import Path

import zstandard

try:
	from src import hud_font
except ImportError:  # run from src/ as a script
	import hud_font

V = "Data\\UI\\Textures\\Vector\\"
ICONS = {
	"health": "Visor\\Status\\HealthIcon.svg",
	"pulse": "Visor\\Status\\pulse.svg",
	"temp-body": "Visor\\Status\\TempBodyIcon.svg",
	"temp-outside": "Visor\\Status\\TempExtIcon.svg",
	"food": "Visor\\Status\\Starvation.svg",
	"water": "Visor\\Status\\Dehydration.svg",
	"oxygen": "Visor\\Status\\O2Tank.svg",
	"intox": "Visor\\Status\\BloodDrugLevel.svg",
	"radiation": "Visor\\Status\\Radiation.svg",
	"lungs": "Visor\\Status\\icon-lungs.svg",
	"pressure": "Visor\\Status\\Pressure.svg",
	"gravity": "MobiGlas\\Icons\\PU_mobiapp_icon_env_gravity.svg",
	"uec": "General\\CommonIcons\\icon_common_currency_uec.svg",
	"crime-badge": "H_HUDScreens\\Visor\\SC\\Default\\Crime_Widget\\icon_common_status_widget_crime_advocacy.svg",
	"quantum-fuel": "General\\CommonIcons\\icon_common_fuel_quantum.svg",
	"hydrogen-fuel": "General\\CommonIcons\\icon_common_fuel_hydrogen.svg",
	"power": "General\\CommonIcons\\icon_common_generator_power.svg",
	"shields": "General\\CommonIcons\\icon_common_generator_shield.svg",
	"coolant": "General\\CommonIcons\\icon_common_coolant.svg",
	"life-support": "General\\CommonIcons\\icon_common_life_support.svg",
	"quantum": "General\\CommonIcons\\icon_common_quantum.svg",
	"location": "MobiGlas\\Icons\\PU_mobiapp_icon_current_location.svg",
	"contract": "MobiGlas\\Icons\\PU_mobiapp_icon_contract.svg",
	"warn-water": "H_HUDScreens\\icon_common_status_widget_dehydration.svg",
	"warn-oxygen": "H_HUDScreens\\icon_common_status_widget_suffocating.svg",
	"warn-pressure": "H_HUDScreens\\icon_common_status_widget_depressurization.svg",
	"warn-heat": "H_HUDScreens\\icon_common_status_widget_hyperthermia.svg",
	"warn-radiation": "H_HUDScreens\\icon_common_status_widget_radiation_damage.svg",
	# Flight states (gear, coupled, cruise, assists)
	"landing-gear": "General\\CommonIcons\\icon_common_landing_gear.svg",
	"landing-gear-down": "General\\CommonIcons\\icon_common_landing_gear_down.svg",
	"coupled": "General\\CommonIcons\\icon_common_cpld.svg",
	"esp": "General\\CommonIcons\\icon_common_esp.svg",
	"g-limiter": "General\\CommonIcons\\icon_common_gforce_limiter.svg",
	"speed-limiter": "General\\CommonIcons\\icon_common_velocity_limiter.svg",
	"vtol": "General\\CommonIcons\\icon_common_vtol.svg",
	"gravity-generator": "General\\CommonIcons\\icon_common_generator_gravity.svg",
	"cruise": "Ships\\General\\HUD_Generic\\hud_generic_vel_target_readout_cruise.svg",  # the square; the HUD writes the "C" on it
	# Buttons (src/web/game-icons.js maps button states and SCK3 icon names to these)
	"thrust": "Ships\\General\\mfd-icon-thrust.svg",  # the power panel's icons
	"weapons-power": "Ships\\General\\mfd-icon-weapons.svg",
	"shield-power": "Ships\\General\\mfd-icon-shield.svg",
	"generator": "Ships\\General\\mfd-icon-generator.svg",
	"light": "General\\CommonIcons\\icon_common_ship_headlight.svg",
	"mode-scm": "General\\CommonIcons\\icon_common_mode_scm.svg",
	"mode-nav": "General\\CommonIcons\\icon_common_mode_qn.svg",
	"door-open": "General\\CommonIcons\\icon_common_door_open.svg",
	"door-closed": "General\\CommonIcons\\icon_common_door_closed.svg",
	"door-locked": "General\\CommonIcons\\icon_common_door_locked.svg",
	"door-unlocked": "General\\CommonIcons\\icon_common_door_unlocked.svg",
	"gravity-comp": "General\\CommonIcons\\icon_common_gravity.svg",
	"jump-drive": "General\\CommonIcons\\icon_common_jump_drive.svg",
	"quantum-travel": "General\\CommonIcons\\quantum_travel.svg",
	"scanning": "General\\CommonIcons\\scanning.svg",
	"mining": "General\\CommonIcons\\icon_common_mining.svg",
	"salvage": "General\\CommonIcons\\icon_common_salvage.svg",
	"guns": "General\\CommonIcons\\guns.svg",
	"flight": "General\\CommonIcons\\flight.svg",
	"turret": "General\\CommonIcons\\icon_common_turret.svg",
	"radar": "General\\CommonIcons\\icon_common_radar.svg",
	"starmap": "MobiGlas\\AppIcons\\mobiglas-app-icon-starmap.svg",
	"mobiglas": "MobiGlas\\AppIcons\\mobiglas-app-icon-home.svg",
	"helmet": "PIT\\Looting\\icon_common_helmet.svg",
	"inventory": "PIT\\inventory_container.svg",
	"ship-landing": "General\\CommonIcons\\icon_services_ship_landing.svg",
	"gimbal-lock": "General\\CommonIcons\\icon_hullscraping_gimbal_lock.svg",
	"gimbal-free": "General\\CommonIcons\\icon_hullscraping_gimbal_free.svg",
	"firemode-burst": "General\\CommonIcons\\icon_weapon_firemode_burst.svg",
	"exit": "General\\MarkerIcons\\ui_icon_entrance_exit.svg",
}
for part in ("Head", "Torso", "Left_Arm", "Right_Arm", "Left_Leg", "Right_Leg"):
	ICONS[f"body-fill-{part.lower().replace('_', '-')}"] = f"Visor\\Status\\BodyFill_{part}.svg"
	ICONS[f"body-line-{part.lower().replace('_', '-')}"] = f"Visor\\Status\\BodyLine_{part}.svg"
INSTALL_DIRS = ("Roberts Space Industries/StarCitizen", "Games/Roberts Space Industries/StarCitizen",
	"Program Files/Roberts Space Industries/StarCitizen")


def default_roots():
	"""The usual StarCitizen folders on every drive that exists."""
	drives = [f"{letter}:/" for letter in "CDEFGHIJKLMNOPQRSTUVWXYZ" if os.path.exists(f"{letter}:/")]
	return [Path(drive) / folder for drive in drives for folder in INSTALL_DIRS]


def find_installs(roots=None):
	"""[{"channel": "LIVE", "p4k": "<path>"}, ...]: every channel folder (LIVE, PTU, ...) holding a Data.p4k under
	`roots` (default: default_roots()), LIVE first, then by name."""
	found = []
	for root in default_roots() if roots is None else roots:
		root = Path(root)
		if not root.is_dir():
			continue
		for channel in sorted(root.iterdir(), key=lambda path: path.name.lower()):
			p4k = channel / "Data.p4k"
			if p4k.is_file() and not any(item["p4k"] == str(p4k) for item in found):
				found.append({"channel": channel.name, "p4k": str(p4k)})
	return sorted(found, key=lambda item: (item["channel"].upper() != "LIVE", item["channel"].lower()))


def central_directory(handle):
	"""{lower-case name: (method, compressed size, local header offset)} for every entry."""
	handle.seek(0, 2)
	size = handle.tell()
	handle.seek(max(0, size - 65536))
	tail = handle.read()
	at = tail.rfind(b"PK\x06\x06")
	_, _, _, _, _, _, _, count, cd_size, cd_offset = struct.unpack("<IQHHIIQQQQ", tail[at:at + 56])
	handle.seek(cd_offset)
	cd = handle.read(cd_size)
	entries, pos = {}, 0
	for _ in range(count):
		fields = struct.unpack_from("<IHHHHHHIIIHHHHHII", cd, pos)
		method, csz, name_len, extra_len, comment_len, offset = fields[4], fields[8], fields[10], fields[11], fields[12], fields[16]
		name = cd[pos + 46:pos + 46 + name_len].decode("utf-8", "replace")
		extra = cd[pos + 46 + name_len:pos + 46 + name_len + extra_len]
		if extra[:2] == b"\x01\x00":
			_, csz, offset = struct.unpack_from("<QQQ", extra, 4)
		entries[name.lower()] = (method, csz, offset)
		pos += 46 + name_len + extra_len + comment_len
	return entries


def read_entry(handle, method, csz, offset):
	handle.seek(offset)
	header = handle.read(30)
	name_len, extra_len = struct.unpack_from("<HH", header, 26)
	handle.seek(offset + 30 + name_len + extra_len)
	data = handle.read(csz)
	if method == 100:
		return zstandard.ZstdDecompressor().decompressobj().decompress(data)
	if method == 0:
		return data
	raise ValueError(f"unsupported compression method {method}")


def gear_variants(out):
	"""The game's gear icon has a down arrow (polygon) next to the wheel: make one without it and one pointing up."""
	gear = out / "landing-gear.svg"
	if not gear.exists():
		return
	svg = gear.read_text(encoding="utf-8")
	arrow = re.search(r"<polygon[^>]*/>", svg)
	if not arrow:
		return
	(out / "landing-gear-none.svg").write_text(svg.replace(arrow.group(0), "").replace('viewBox="0 0 64 64"', 'viewBox="-7 0 48 64"'), encoding="utf-8")
	ys = [float(y) for y in re.findall(r"[\d.]+,([\d.]+)", arrow.group(0))]
	flip = min(ys) + max(ys)  # mirror the arrow within its own height
	(out / "landing-gear-up.svg").write_text(svg.replace(arrow.group(0), f'<g transform="translate(0 {flip:g}) scale(1 -1)">{arrow.group(0)}</g>'), encoding="utf-8")


def fit_mobiglas(out):
	"""The game's mobiGlas icon is a small drawing in the corner of a huge frame: frame just the drawing. Also run at every
	start, for icons that were extracted before this."""
	icon = out / "mobiglas.svg"
	if not icon.exists():
		return
	svg = icon.read_text(encoding="utf-8")
	if 'viewBox="0 0 640 640"' in svg:
		icon.write_text(svg.replace('viewBox="0 0 640 640"', 'viewBox="45 56 73 73"').replace('overflow="visible"', ""), encoding="utf-8")


# The visor status panel (the overlay's panel): its shape, and the lit base per style (default + maker variants).
VISOR_FILL = "data\\ui\\textures\\vector\\h_hudscreens\\visor\\sc\\default\\pu_generic_visor_status_widget_fill_1.svg"
VISOR_BASES = {
	"default": "data\\ui\\textures\\h_hudscreens\\visor\\sc\\default\\pu_generic_visor_status_widget_lower_bucket_1.dds",
	"aegis": "data\\ui\\textures\\h_hudscreens\\visor\\sc\\aegs\\aegis_visor_status_widget_lower_bucket_diff.dds",
	"anvil": "data\\ui\\textures\\h_hudscreens\\visor\\sc\\anvl\\anvil_visor_status_widget_lower_bucket_diff.dds",
	"argo": "data\\ui\\textures\\h_hudscreens\\visor\\sc\\argo\\argo_visor_status_widget_lower_bucket_1.dds",
	"drake": "data\\ui\\textures\\h_hudscreens\\visor\\sc\\drak\\drak_visor_status_widget_lower_bucket_1.dds",
}
HUD_FONT_SWF = "data\\ui\\fonts\\shared\\fonts_en.swf"


def visor_parts(handle, entries, out):
	"""Write visor/fill.svg, visor/base-<style>.png and hud-font.json. Returns the paths not found."""
	from io import BytesIO
	from PIL import Image
	missing = []
	visor = out / "visor"
	visor.mkdir(parents=True, exist_ok=True)
	if VISOR_FILL in entries:
		(visor / "fill.svg").write_bytes(read_entry(handle, *entries[VISOR_FILL]))
	else:
		missing.append(VISOR_FILL)
	for style, path in VISOR_BASES.items():
		if path not in entries:
			missing.append(path)
			continue
		Image.open(BytesIO(read_entry(handle, *entries[path]))).save(visor / f"base-{style}.png")
	if HUD_FONT_SWF in entries:
		font = hud_font.export(read_entry(handle, *entries[HUD_FONT_SWF]))
		(out / "hud-font.json").write_text(json.dumps(font, separators=(",", ":")), encoding="utf-8")
	else:
		missing.append(HUD_FONT_SWF)
	return missing


def extract(p4k, out, progress=None):
	"""Write every icon, the visor parts and the HUD font from `p4k` into `out`. Returns the game paths not found
	(a game version may lack some). `progress(done, total)` is called after each step, last with done == total."""
	out = Path(out)
	out.mkdir(parents=True, exist_ok=True)
	total = len(ICONS) + 1  # every icon, then the visor parts and font
	done = 0
	missing = []
	with open(p4k, "rb") as handle:
		entries = central_directory(handle)
		for short, path in ICONS.items():
			entry = entries.get((V + path).lower())
			if entry:
				(out / f"{short}.svg").write_bytes(read_entry(handle, *entry))
			else:
				missing.append(path)
			done += 1
			if progress:
				progress(done, total)
		missing += visor_parts(handle, entries, out)
	gear_variants(out)
	fit_mobiglas(out)
	if progress:
		progress(total, total)
	return missing
