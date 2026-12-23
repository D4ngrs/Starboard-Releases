"""What a scan signature stands for. A cluster shows one rock's signature times the number of rocks.

Ship minerals: three community lists agree (game versions 4.7 to 5.0, checked 2026-12-22); the largest clusters are the
larger of what they say. Not known yet: the rocks of Nyx I, new in 5.0. Hand, vehicle and salvage signatures don't name
a mineral, and one number can fit several of them.
"""

SHIP = [  # name, signature of one rock, largest cluster
	("Quantainium", 3170, 2), ("Stileron", 3185, 2), ("Savrilium", 3200, 2),
	("Ouratite", 3370, 3), ("Riccite", 3385, 3), ("Lindinium", 3400, 3),
	("Beryl", 3540, 4), ("Taranite", 3555, 4), ("Borase", 3570, 4), ("Gold", 3585, 4), ("Bexalite", 3600, 6),
	("Laranite", 3825, 5), ("Aslarite", 3840, 5), ("Titanium", 3855, 5), ("Tungsten", 3870, 5), ("Agricium", 3885, 5), ("Torite", 3900, 5),
	("Hephaestanite", 4180, 6), ("Tin", 4195, 6), ("Quartz", 4210, 6), ("Corundum", 4225, 6), ("Copper", 4240, 6),
	("Silicon", 4255, 6), ("Iron", 4270, 6), ("Aluminum", 4285, 6), ("Ice", 4300, 6),
]
OTHER = [("Hand mining", 3000, 25), ("Ground vehicle", 4000, 25), ("Salvage panels", 2000, 50)]


def identify(signature):
	"""[{"name", "count", "ship"}, ...] of everything the number fits, ship minerals first; [] if nothing."""
	return [{"name": name, "count": signature // one, "ship": group is SHIP}
		for group in (SHIP, OTHER) for name, one, most in group if signature % one == 0 and 1 <= signature // one <= most]
