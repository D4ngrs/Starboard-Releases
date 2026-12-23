"""AFK kick timer, modelled on the game's own: 15 minutes without in-game input.

- Only input that reaches the game resets it. The elevated HUD reports in-game
  key presses (activity()); input while tabbed out never reaches this class.
- The timer keeps running while tabbed out, like the real one.
- Outside the universe (main menu, loading into it) there is no AFK kick: the
  timer stays at zero. It starts only once the game reports GAME_STATE_IN_GAME,
  never in the default (UNSPECIFIED) state.
- The warning shows once idle >= warning_seconds; the countdown then starts
  at kick_seconds - warning_seconds (e.g. 15 s -> 14:45).
"""

KICK_SECONDS = 15 * 60
MENU_STATES = ("GAME_STATE_FRONT_END", "GAME_STATE_LOADING")
IN_GAME_STATE = "GAME_STATE_IN_GAME"


class AfkTimer:
	def __init__(self, now, kick_seconds=KICK_SECONDS):
		self.kick_seconds = kick_seconds
		self.last_activity = now
		self.in_menu = True

	def activity(self, now):
		"""In-game input: restart the countdown."""
		self.last_activity = max(self.last_activity, now)

	def set_game_state(self, game_state, now):
		"""The countdown starts only on GAME_STATE_IN_GAME. Menu and loading stop it.
		Any other state (the default UNSPECIFIED, a telemetry dropout) changes nothing:
		it neither starts a stopped timer nor stops a running one."""
		if game_state == IN_GAME_STATE:
			if self.in_menu:
				self.last_activity = now  # entering the universe: start fresh
			self.in_menu = False
		elif game_state in MENU_STATES:
			self.in_menu = True
		if self.in_menu:
			self.last_activity = now

	def idle_seconds(self, now):
		if self.in_menu:
			return 0.0
		return min(float(self.kick_seconds), max(0.0, now - self.last_activity))

	def status(self, now, warning_seconds):
		idle = self.idle_seconds(now)
		warning_seconds = max(0, min(int(warning_seconds), self.kick_seconds))
		return {
			"idle_seconds": idle,
			"warning_seconds": warning_seconds,
			"warning_active": not self.in_menu and idle >= warning_seconds,
			"kicking_seconds_remaining": max(0.0, self.kick_seconds - idle),
			"in_menu": self.in_menu,
		}
