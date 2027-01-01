"""What an item is, from the game's English texts."""
import json

import pytest

from src import game_assets, item_types
from src.item_types import item_of, parse
from tests.test_game_assets import fake_p4k

TEXTS = r"""item_Name_gun=Demeco "Camo" LMG
item_Desc_gun=Manufacturer: X\nItem Type: LMG \nClass: Energy (Laser)
Nozzle_Fast_Name,P=Lindstrom
Nozzle_Fast_Desc,P=Item Type: Fuel Nozzle\nMore
item_Name_kap_combat_heavy_arms_01=Monde Arms
item_Desc_kap_combat_heavy_arms_01=tem Type: Heavy Armor\nMore
item_Name_qrt_specialist_medium_legs_01=Antium Legs
item_NameSHLD_fr66=FR-66
item_DescSHLD_fr66=Item Type: Shield Generator\nManufacturer: G\nSize: S1\nGrade: A \nClass: Military
item_Name_a=Twin
item_Desc_a=Item Type: Pistol\n
item_Name_b=Twin
item_Desc_b=Item Type: Cooler\n
item_Name_c=Nothing said"""


def told(what, size=None, grade=None, group=None):
	return {"type": what, "size": size, "grade": grade, "class": group}


def test_items_from_the_texts():
	items, shield = parse(TEXTS), told("Shield Generator", 1, "A", "Military")
	assert items == {'demeco "camo" lmg': told("LMG", group="Laser"), "lindstrom": told("Fuel Nozzle"), "monde arms": told("Heavy Armor"), "antium legs": told("Medium Armor"), "fr-66": shield}
	assert [item_of(name, items) for name in ("Monde Arms", "SHLD S1 MIL-A (FR-66)", "Other LMG", "Unknown", "Battery (30 cap)")] == [told("Heavy Armor"), shield, told("LMG"), told(None), told(None)]
	two = parse("item_Name_a=Twin\nitem_Desc_a=Item Type: Cooler\\nSize: 1\\nGrade: C\nitem_Name_b=Twin\nitem_Desc_b=Item Type: Cooler\\nSize: 2\\nGrade: C")
	assert two == {"twin": told("Cooler", None, "C")}  # which size isn't known


def test_read_once_per_game_version(tmp_path, monkeypatch):
	p4k = tmp_path / "Data.p4k"
	fake_p4k(p4k, {item_types.TEXTS: TEXTS.encode()})
	assert item_types.refresh(p4k, tmp_path)["fr-66"]["size"] == 1
	monkeypatch.setattr(game_assets, "read_entry", lambda *_: pytest.fail("read again"))
	assert len(item_types.refresh(p4k, tmp_path)) == len(item_types.refresh(None, tmp_path)) == 5
	monkeypatch.undo()
	fake_p4k(p4k, {item_types.TEXTS: b"item_Name_new=New\nitem_Desc_new=Item Type: Cooler\\n and more"})
	types = item_types.refresh(p4k, tmp_path)
	assert (types["new"]["type"], types["fr-66"]["type"]) == ("Cooler", "Shield Generator")  # names the game dropped stay known
	assert json.loads((tmp_path / item_types.FILE).read_text(encoding="utf-8"))["items"] == types
	(tmp_path / item_types.FILE).write_text(json.dumps({"game": None, "types": {"a": "b"}}), encoding="utf-8")  # an older Starboard's
	assert item_types.refresh(p4k, tmp_path) == {"new": told("Cooler")}
