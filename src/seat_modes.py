"""Leaving a seat's mode, such as scanning. The game's own key is a toggle, but apps only get actions that switch a mode on
(v_set_scan_mode). So the way out is another mode: the one from before, else the next that works. Which of them the game accepts
depends on ship, seat and SCM or NAV, so the telemetry has the last word: the mode is left once it says so."""
import asyncio

PREFIX = "ACTOR_OPERATOR_MODE_"
# Modes to go back to. Scanning, mining and the like aren't: leaving one must not end in another.
SET = {"FLIGHT": "v_set_flight_mode", "COMBAT": "v_set_guns_mode", "QUANTUM_NAVIGATION": "v_set_quantum_mode"}
LAST = "v_operator_mode_cycle_forward"
WAIT_S = 0.6  # a frame comes every 50 ms


class SeatMode:
	"""The mode the telemetry reports now, and the last one worth going back to."""

	def __init__(self):
		self.now = self.before = None

	def saw(self, mode):
		mode = mode.removeprefix(PREFIX) if mode else None
		if mode != self.now and self.now in SET:
			self.before = self.now
		self.now = mode

	def ways_out(self):
		"""The actions to try, in order."""
		first = [self.before] if self.before else []
		modes = [mode for mode in dict.fromkeys([*first, "FLIGHT", "COMBAT"]) if mode != self.now]
		return [*(SET[mode] for mode in modes), LAST]

	async def leave(self, send):
		"""Try the ways out until the reported mode changes. `send(action)` -> its result's status. -> True when it was left."""
		left = self.now
		for action in self.ways_out():
			if await send(action) != "TRIGGER_GAME_ACTION_STATUS_OK":
				continue
			for _ in range(round(WAIT_S / 0.05)):
				if self.now != left:
					return True
				await asyncio.sleep(0.05)
		return self.now != left
