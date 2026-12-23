"""Keep an overlay window tied to the Star Citizen window.

Placement rules (see decide_placement):
- Game foreground: overlay is TOPMOST over the game's client area.
- Game in the background (and show_when_tabbed_out): overlay is placed in the
  normal Z-order directly above the game window, so it stays visible on the
  game but every window that is above the game (browser, Discord...) also
  covers the overlay.
- Game minimised, closed, hidden by the user, or tabbed out with
  show_when_tabbed_out off: overlay hidden.

Driven by SetWinEventHook events, no polling. The hooking thread must pump
Windows messages (a Tk mainloop does).
"""

import ctypes
import os


TARGET_DEFAULT = "starcitizen.exe"

HIDE = "hide"
TOPMOST = "topmost"
TOP_OF_NORMAL = "top_of_normal"  # HWND_NOTOPMOST: top of the non-topmost band
AFTER = "after"  # directly below the given window, i.e. directly above the game


def is_game_process(name, target=TARGET_DEFAULT):
	"""Exact image-name match. A prefix match would also hit StarCitizen_Launcher.exe."""
	return bool(name) and name.lower() == target.lower()


def pick_main_window(candidates):
	"""candidates: list of (hwnd, area). The largest window is the game's main window."""
	usable = [item for item in candidates if item[1] > 0]
	if not usable:
		return None
	return max(usable, key=lambda item: item[1])[0]


def decide_placement(
	has_game,
	game_foreground,
	game_minimized=False,
	user_hidden=False,
	editing=False,
	show_when_tabbed_out=True,
	window_above_game=None,
	window_above_is_topmost=False,
	capturing=False,
):
	"""Return (action, insert_after_hwnd)."""
	# Taking the Overlay tab's picture of the game: out of the way, even in edit mode (user, 2026-12-21).
	if capturing or not has_game or game_minimized:
		return (HIDE, None)
	# Edit mode shows the overlay whatever hid it, but stacks it like normal: it takes the mouse over the whole game,
	# so on top of everything it would block every window over the game.
	if user_hidden and not editing:
		return (HIDE, None)
	if game_foreground:
		return (TOPMOST, None)
	if not show_when_tabbed_out and not editing:
		return (HIDE, None)
	if window_above_game is None or window_above_is_topmost:
		# Nothing normal is above the game: the game is the top non-topmost window.
		return (TOP_OF_NORMAL, None)
	return (AFTER, window_above_game)


if os.name == "nt":
	import ctypes.wintypes as wt

	user32 = ctypes.WinDLL("user32", use_last_error=True)
	kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

	WINEVENTPROC = ctypes.WINFUNCTYPE(
		None, wt.HANDLE, wt.DWORD, wt.HWND, wt.LONG, wt.LONG, wt.DWORD, wt.DWORD
	)
	ENUMPROC = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)

	user32.SetWinEventHook.restype = wt.HANDLE
	user32.SetWinEventHook.argtypes = [
		wt.DWORD, wt.DWORD, wt.HMODULE, WINEVENTPROC, wt.DWORD, wt.DWORD, wt.DWORD,
	]
	user32.UnhookWinEvent.argtypes = [wt.HANDLE]
	user32.SetWindowPos.argtypes = [
		wt.HWND, wt.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wt.UINT,
	]
	user32.GetForegroundWindow.restype = wt.HWND
	user32.WindowFromPoint.restype = wt.HWND
	user32.WindowFromPoint.argtypes = [wt.POINT]
	user32.GetAncestor.restype = wt.HWND
	user32.GetAncestor.argtypes = [wt.HWND, wt.UINT]
	user32.GetWindow.restype = wt.HWND
	user32.GetWindow.argtypes = [wt.HWND, wt.UINT]
	user32.GetAncestor.restype = wt.HWND
	user32.GetAncestor.argtypes = [wt.HWND, wt.UINT]
	user32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
	user32.GetWindowLongPtrW.argtypes = [wt.HWND, ctypes.c_int]
	user32.SetWindowLongPtrW.restype = ctypes.c_ssize_t
	user32.SetWindowLongPtrW.argtypes = [wt.HWND, ctypes.c_int, ctypes.c_ssize_t]
	user32.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
	user32.IsWindow.argtypes = [wt.HWND]
	user32.IsWindowVisible.argtypes = [wt.HWND]
	user32.IsIconic.argtypes = [wt.HWND]
	user32.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
	user32.GetClientRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
	user32.GetWindowRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
	user32.ClientToScreen.argtypes = [wt.HWND, ctypes.POINTER(wt.POINT)]
	user32.GetWindowTextW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
	user32.EnumWindows.argtypes = [ENUMPROC, wt.LPARAM]

	GWL_EXSTYLE = -20
	GW_HWNDPREV = 3
	GW_OWNER = 4
	GA_ROOT = 2
	WS_EX_TOPMOST = 0x00000008
	WS_EX_TRANSPARENT = 0x00000020
	WS_EX_TOOLWINDOW = 0x00000080
	WS_EX_NOACTIVATE = 0x08000000
	HWND_TOPMOST = wt.HWND(-1)
	HWND_NOTOPMOST = wt.HWND(-2)
	SWP_NOSIZE = 0x0001
	SWP_NOMOVE = 0x0002
	SWP_NOACTIVATE = 0x0010
	SWP_SHOWWINDOW = 0x0040
	SWP_NOOWNERZORDER = 0x0200
	SW_HIDE = 0
	SW_RESTORE = 9
	GA_ROOT = 2
	EVENT_SYSTEM_FOREGROUND = 0x0003
	EVENT_SYSTEM_MINIMIZESTART = 0x0016
	EVENT_SYSTEM_MINIMIZEEND = 0x0017
	EVENT_OBJECT_DESTROY = 0x8001
	EVENT_OBJECT_SHOW = 0x8002
	EVENT_OBJECT_HIDE = 0x8003
	EVENT_OBJECT_REORDER = 0x8004
	EVENT_OBJECT_LOCATIONCHANGE = 0x800B
	WINEVENT_OUTOFCONTEXT = 0x0000
	WINEVENT_SKIPOWNPROCESS = 0x0002
	OBJID_WINDOW = 0
	CHILDID_SELF = 0
	PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

	def enable_dpi_awareness():
		try:
			user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # per-monitor v2
		except Exception:
			pass

	def lower_priority():
		"""This process runs behind everything else."""
		kernel32.GetCurrentProcess.restype = wt.HANDLE
		kernel32.SetPriorityClass.argtypes = [wt.HANDLE, wt.DWORD]
		kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), 0x00004000)  # BELOW_NORMAL_PRIORITY_CLASS

	def window_pid(hwnd):
		pid = wt.DWORD()
		user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
		return pid.value

	def image_name(pid):
		handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
		if not handle:
			return ""
		try:
			size = wt.DWORD(1024)
			buffer = ctypes.create_unicode_buffer(1024)
			if kernel32.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
				return os.path.basename(buffer.value).lower()
			return ""
		finally:
			kernel32.CloseHandle(handle)

	def window_text(hwnd):
		buffer = ctypes.create_unicode_buffer(256)
		user32.GetWindowTextW(hwnd, buffer, 256)
		return buffer.value

	def window_area(hwnd):
		rect = wt.RECT()
		if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
			return 0
		return max(0, rect.right - rect.left) * max(0, rect.bottom - rect.top)

	def client_rect_on_screen(hwnd):
		rect = wt.RECT()
		if not user32.GetClientRect(hwnd, ctypes.byref(rect)):
			return None
		origin = wt.POINT(0, 0)
		user32.ClientToScreen(hwnd, ctypes.byref(origin))
		return (origin.x, origin.y, origin.x + rect.right, origin.y + rect.bottom)

	def is_minimized(hwnd):
		return bool(user32.IsIconic(hwnd))

	def is_topmost(hwnd):
		return bool(user32.GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST)

	def foreground_pid():
		hwnd = user32.GetForegroundWindow()
		return window_pid(hwnd) if hwnd else 0

	def foreground_window():
		return user32.GetForegroundWindow() or None

	def find_window(target=TARGET_DEFAULT):
		"""The game's main window, whether it is the active one or not."""
		candidates = []

		def visit(hwnd, _):
			if user32.IsWindowVisible(hwnd) and not user32.GetWindow(hwnd, GW_OWNER) and is_game_process(image_name(window_pid(hwnd)), target):
				candidates.append((hwnd, window_area(hwnd)))
			return True

		user32.EnumWindows(ENUMPROC(visit), 0)
		return pick_main_window(candidates)

	MIDDLE = [(x, y) for x in (22, 38, 54) for y in (27, 52, 78)]  # in percent of the window
	EVERYWHERE = [(x, y) for x in range(2, 100, 6) for y in range(2, 100, 8)]

	def uncovered(hwnd, rect, spots=MIDDLE):
		"""Whether no other window lies over these spots of this one. Click-through windows don't count: the overlay is
		one."""
		left, top, right, bottom = rect
		points = [(left + (right - left) * x // 100, top + (bottom - top) * y // 100) for x, y in spots]
		return all(user32.GetAncestor(user32.WindowFromPoint(wt.POINT(*point)), GA_ROOT) == hwnd for point in points)

	def bring_to_front(hwnd):
		"""Give hwnd the keyboard focus. Windows only lets the process with the last input do that, so share input
		with the current foreground window's thread for the moment."""
		foreground = user32.GetForegroundWindow()
		theirs = user32.GetWindowThreadProcessId(foreground, None) if foreground else 0
		mine = ctypes.windll.kernel32.GetCurrentThreadId()
		attached = bool(theirs and theirs != mine and user32.AttachThreadInput(mine, theirs, True))
		try:
			user32.BringWindowToTop(hwnd)
			user32.SetForegroundWindow(hwnd)
		finally:
			if attached:
				user32.AttachThreadInput(mine, theirs, False)

	def restore(hwnd):
		user32.ShowWindow(hwnd, SW_RESTORE)

	def set_ex_style(hwnd, add=0, remove=0):
		style = user32.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)
		user32.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (style | add) & ~remove)

	class GameWindowGate:
		"""Positions overlay_hwnd according to decide_placement on every relevant window event."""

		def __init__(self, overlay_hwnd, target=TARGET_DEFAULT, title=None,
				show_when_tabbed_out=True, on_change=None, log=None):
			self.overlay = overlay_hwnd
			self.target = target
			self.title = title
			self.show_when_tabbed_out = show_when_tabbed_out
			self.on_change = on_change
			self.log = log  # optional callable(dict) for diagnostics
			self.last_log = None
			self.own_pid = os.getpid()
			self.game_hwnd = None
			self.game_pid = 0
			self.game_foreground = False
			self.editing = False
			self.user_hidden = False
			self.capturing = False
			self.rect = None
			self.action = None
			self._proc = WINEVENTPROC(self._on_event)
			self._hooks = []
			set_ex_style(self.overlay, add=WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)

		def start(self):
			flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS
			for low, high in (
				(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
				(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND),
				(EVENT_OBJECT_DESTROY, EVENT_OBJECT_REORDER),
				(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE),
			):
				self._hooks.append(user32.SetWinEventHook(low, high, None, self._proc, 0, 0, flags))
			self.refresh()

		def stop(self):
			for hook in self._hooks:
				user32.UnhookWinEvent(hook)
			self._hooks = []

		def set_capturing(self, capturing):
			self.capturing = capturing
			self.refresh()

		def set_editing(self, editing):
			self.editing = editing
			self.refresh()

		def set_user_hidden(self, hidden):
			if hidden != self.user_hidden:
				self.user_hidden = hidden
				self.refresh()

		def _matches(self, hwnd):
			if not user32.IsWindowVisible(hwnd) or user32.GetWindow(hwnd, GW_OWNER):
				return False
			pid = window_pid(hwnd)
			if pid == self.own_pid or not is_game_process(image_name(pid), self.target):
				return False
			return self.title is None or self.title in window_text(hwnd)

		def find_game_window(self):
			candidates = []

			def visit(hwnd, _):
				if self._matches(hwnd):
					candidates.append((hwnd, window_area(hwnd)))
				return True

			user32.EnumWindows(ENUMPROC(visit), 0)
			return pick_main_window(candidates)

		def _on_event(self, hook, event, hwnd, id_object, id_child, thread, time_ms):
			try:
				if event == EVENT_OBJECT_REORDER:
					# Z-order changed somewhere; only matters while we sit in the normal band.
					if self.action in (AFTER, TOP_OF_NORMAL):
						self.refresh()
					return
				if id_object != OBJID_WINDOW or id_child != CHILDID_SELF or not hwnd:
					return
				if event == EVENT_OBJECT_LOCATIONCHANGE and hwnd != self.game_hwnd:
					return
				if event in (EVENT_OBJECT_SHOW, EVENT_OBJECT_HIDE, EVENT_OBJECT_DESTROY) and hwnd != self.game_hwnd:
					if event != EVENT_OBJECT_SHOW or user32.GetAncestor(hwnd, GA_ROOT) != hwnd:
						return
					if not self._matches(hwnd):
						return
				self.refresh()
			except Exception:
				pass  # never let an exception escape into user32

		def window_above_game(self):
			# Skip our own window and invisible ones (e.g. the game's "Default IME" window).
			above = user32.GetWindow(self.game_hwnd, GW_HWNDPREV)
			while above and (above == self.overlay or not user32.IsWindowVisible(above)):
				above = user32.GetWindow(above, GW_HWNDPREV)
			return above or None

		def refresh(self):
			if self.game_hwnd and not user32.IsWindow(self.game_hwnd):
				self.game_hwnd = None
			if not self.game_hwnd or not user32.IsWindowVisible(self.game_hwnd):
				self.game_hwnd = self.find_game_window()
			game = self.game_hwnd
			self.game_pid = window_pid(game) if game else 0
			foreground = user32.GetForegroundWindow()
			self.game_foreground = bool(game and foreground and window_pid(foreground) == window_pid(game))
			above = self.window_above_game() if game else None
			action, after = decide_placement(
				has_game=bool(game),
				game_foreground=self.game_foreground,
				game_minimized=bool(game and user32.IsIconic(game)),
				user_hidden=self.user_hidden,
				editing=self.editing,
				capturing=self.capturing,
				show_when_tabbed_out=self.show_when_tabbed_out,
				window_above_game=above,
				window_above_is_topmost=bool(above and is_topmost(above)),
			)
			rect = client_rect_on_screen(game) if game else None
			if rect is None or rect[2] <= rect[0] or rect[3] <= rect[1]:
				action = HIDE
			ok = None
			if action == HIDE:
				user32.ShowWindow(self.overlay, SW_HIDE)
			else:
				# Inserting after a non-topmost window also drops the topmost flag, in one
				# step, so the overlay never flashes above the newly active window.
				insert_after = {TOPMOST: HWND_TOPMOST, TOP_OF_NORMAL: HWND_NOTOPMOST}.get(action, after)
				left, top, right, bottom = rect
				ok = bool(user32.SetWindowPos(
					self.overlay, insert_after, left, top, right - left, bottom - top,
					SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
				))
				error = ctypes.get_last_error() if not ok else 0
			if self.log:
				entry = {
					"action": action,
					"rect": rect,
					"foreground": image_name(window_pid(foreground)) if foreground else "",
					"game_minimized": bool(game and user32.IsIconic(game)),
					"user_hidden": self.user_hidden,
					"editing": self.editing,
					"above": [above, image_name(window_pid(above)), window_text(above), is_topmost(above)] if above else None,
					"setwindowpos_ok": ok,
					"error": error if ok is False else 0,
					"overlay_visible": bool(user32.IsWindowVisible(self.overlay)),
					"overlay_topmost": is_topmost(self.overlay),
				}
				if entry != self.last_log:
					self.last_log = entry
					self.log(entry)
			changed = (action, rect) != (self.action, self.rect)
			self.action = action
			self.rect = rect
			if changed and self.on_change:
				self.on_change(self)
