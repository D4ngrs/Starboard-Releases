"""Global key presses via Raw Input (WM_INPUT with RIDEV_INPUTSINK).

GetAsyncKeyState misses keys while Star Citizen is foreground (the game reads
raw input), and a non-elevated process sees none of them; the HUD runs
elevated for that.

Raw Input, not a low-level hook (WH_KEYBOARD_LL): Windows waits for every LL
hook on every key event system-wide, including the input the game synthesizes
for triggered actions. A Python hook stalled that pipeline and made the
button page's actions land late. Raw input is delivered to us as messages,
after the fact: we can be slow without delaying anyone, and never eat a key
(F4 still reaches the game as the camera toggle).
"""

import ctypes
import os
import threading
import time


class EdgeTracker:
	"""Turns key down/up into one press per physical press (auto-repeat ignored),
	and remembers every key that is held, hotkey or not (for the AFK timer)."""

	def __init__(self, keys, tap_keys=(), tap_seconds=0.3, clock=time.monotonic):
		# Tap keys count on release, and only after a short press: holding F4 adjusts the camera without switching the
		# view (user, 2026-12-21). The game's own tap time isn't known; 0.3 s is a guess.
		self.keys = set(keys)
		self.tap_keys = set(tap_keys)
		self.tap_seconds = tap_seconds
		self.clock = clock
		self.since = {}
		self.down = set()
		self.held = set()
		self.presses = []
		self.lock = threading.Lock()

	def listen_for(self, keys, tap_keys=()):
		"""Other keys from now on. One that is held right now (just chosen in Settings) counts from its next press."""
		with self.lock:
			self.keys, self.tap_keys = set(keys), set(tap_keys)
			self.down = self.held & self.keys
			self.since, self.presses = {}, []

	def key_down(self, vk):
		with self.lock:
			self.held.add(vk)
			if vk in self.keys and vk not in self.down:
				self.down.add(vk)
				if vk in self.tap_keys:
					self.since[vk] = self.clock(), frozenset(self.held)
				else:
					self.presses.append((vk, frozenset(self.held)))

	def key_up(self, vk):
		with self.lock:
			start, held = self.since.pop(vk, (None, None))
			if start is not None and vk in self.down and self.clock() - start < self.tap_seconds:
				self.presses.append((vk, held))
			self.down.discard(vk)
			self.held.discard(vk)

	def held_keys(self):
		with self.lock:
			return set(self.held)

	def any_held(self, get_async_key_state):
		"""True if a key seen going down is still down. A held key sends no new
		key-down in game, so this is polled. The live state also drops keys whose
		key-up was missed, so a lost key-up can't count as activity forever."""
		with self.lock:
			self.held = {vk for vk in self.held if get_async_key_state(vk) & 0x8000}
			return bool(self.held)

	def take(self):
		"""The presses since the last call: (key, every key held when it went down)."""
		with self.lock:
			presses, self.presses = self.presses, []
		return presses


if os.name == "nt":
	import ctypes.wintypes as wt

	user32 = ctypes.WinDLL("user32", use_last_error=True)
	kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

	LRESULT = ctypes.c_ssize_t
	WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM)

	class RAWINPUTDEVICE(ctypes.Structure):
		_fields_ = [("usUsagePage", wt.USHORT), ("usUsage", wt.USHORT), ("dwFlags", wt.DWORD), ("hwndTarget", wt.HWND)]

	class RAWINPUTHEADER(ctypes.Structure):
		_fields_ = [("dwType", wt.DWORD), ("dwSize", wt.DWORD), ("hDevice", wt.HANDLE), ("wParam", wt.WPARAM)]

	class RAWKEYBOARD(ctypes.Structure):
		_fields_ = [
			("MakeCode", wt.USHORT), ("Flags", wt.USHORT), ("Reserved", wt.USHORT),
			("VKey", wt.USHORT), ("Message", wt.UINT), ("ExtraInformation", wt.ULONG),
		]

	class RAWDATA(ctypes.Union):
		# Room for RAWMOUSE too (larger than RAWKEYBOARD): only the keyboard fields are read.
		_fields_ = [("keyboard", RAWKEYBOARD), ("space", ctypes.c_ubyte * 48)]

	class RAWINPUT(ctypes.Structure):
		_anonymous_ = ("data",)
		_fields_ = [("header", RAWINPUTHEADER), ("data", RAWDATA)]

	class WNDCLASSW(ctypes.Structure):
		_fields_ = [
			("style", wt.UINT), ("lpfnWndProc", WNDPROC), ("cbClsExtra", ctypes.c_int), ("cbWndExtra", ctypes.c_int),
			("hInstance", wt.HINSTANCE), ("hIcon", wt.HICON), ("hCursor", wt.HANDLE), ("hbrBackground", wt.HBRUSH),
			("lpszMenuName", wt.LPCWSTR), ("lpszClassName", wt.LPCWSTR),
		]

	user32.DefWindowProcW.restype = LRESULT
	user32.DefWindowProcW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
	user32.RegisterClassW.argtypes = [ctypes.POINTER(WNDCLASSW)]
	user32.CreateWindowExW.restype = wt.HWND
	user32.CreateWindowExW.argtypes = [
		wt.DWORD, wt.LPCWSTR, wt.LPCWSTR, wt.DWORD, ctypes.c_int, ctypes.c_int,
		ctypes.c_int, ctypes.c_int, wt.HWND, wt.HMENU, wt.HINSTANCE, wt.LPVOID,
	]
	user32.DestroyWindow.argtypes = [wt.HWND]
	user32.RegisterRawInputDevices.argtypes = [ctypes.POINTER(RAWINPUTDEVICE), wt.UINT, wt.UINT]
	user32.GetRawInputData.argtypes = [wt.HANDLE, wt.UINT, ctypes.c_void_p, ctypes.POINTER(wt.UINT), wt.UINT]
	user32.GetMessageW.argtypes = [ctypes.POINTER(wt.MSG), wt.HWND, wt.UINT, wt.UINT]
	user32.DispatchMessageW.argtypes = [ctypes.POINTER(wt.MSG)]
	user32.PostThreadMessageW.argtypes = [wt.DWORD, wt.UINT, wt.WPARAM, wt.LPARAM]
	kernel32.GetModuleHandleW.restype = wt.HMODULE

	WM_QUIT = 0x0012
	WM_INPUT = 0x00FF
	RID_INPUT = 0x10000003
	RIM_TYPEMOUSE = 0
	RIM_TYPEKEYBOARD = 1
	RI_KEY_BREAK = 0x01
	RIDEV_INPUTSINK = 0x00000100
	WS_POPUP = 0x80000000
	CLASS_NAME = "SCCompanionRawKeys"

	class RawKeyboard:
		"""Same interface as the old hook: start(), stop(), take(), on_key_down(vk)."""

		def __init__(self, keys, on_key_down=None, on_mouse=None, tap_keys=()):
			"""on_key_down(vk) runs on the input thread for every key press (repeats too);
			on_mouse() for every mouse input (movement, buttons, wheel) when given."""
			self.tracker = EdgeTracker(keys, tap_keys)
			self.on_key_down = on_key_down
			self.on_mouse = on_mouse
			self._proc = WNDPROC(self._wndproc)
			self.hwnd = None
			self.registered = False
			self.thread_id = None
			self._ready = threading.Event()
			self._thread = None

		def start(self):
			"""Register for raw keyboard input on its own message thread. True when registered."""
			self._thread = threading.Thread(target=self._run, name="raw-keyboard", daemon=True)
			self._thread.start()
			self._ready.wait(2)
			return self.registered

		def _run(self):
			self.thread_id = kernel32.GetCurrentThreadId()
			instance = kernel32.GetModuleHandleW(None)
			wc = WNDCLASSW()
			wc.lpfnWndProc = self._proc
			wc.hInstance = instance
			wc.lpszClassName = CLASS_NAME
			user32.RegisterClassW(ctypes.byref(wc))
			self.hwnd = user32.CreateWindowExW(0, CLASS_NAME, "keys", WS_POPUP, 0, 0, 1, 1, None, None, instance, None)
			if self.hwnd:
				devices = [RAWINPUTDEVICE(1, 6, RIDEV_INPUTSINK, self.hwnd)]  # generic desktop / keyboard
				if self.on_mouse:
					devices.append(RAWINPUTDEVICE(1, 2, RIDEV_INPUTSINK, self.hwnd))  # generic desktop / mouse
				array = (RAWINPUTDEVICE * len(devices))(*devices)
				self.registered = bool(user32.RegisterRawInputDevices(array, len(devices), ctypes.sizeof(RAWINPUTDEVICE)))
			self._ready.set()
			if not self.registered:
				return
			msg = wt.MSG()
			while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
				user32.DispatchMessageW(ctypes.byref(msg))
			user32.DestroyWindow(self.hwnd)

		def stop(self):
			if self.thread_id and self._thread and self._thread.is_alive():
				user32.PostThreadMessageW(self.thread_id, WM_QUIT, 0, 0)
				self._thread.join(1)

		def take(self):
			return self.tracker.take()

		def listen_for(self, keys, tap_keys=()):
			self.tracker.listen_for(keys, tap_keys)

		def any_held(self):
			return self.tracker.any_held(user32.GetAsyncKeyState)

		def _wndproc(self, hwnd, msg, wparam, lparam):
			if msg == WM_INPUT:
				try:
					raw = RAWINPUT()
					size = wt.UINT(ctypes.sizeof(RAWINPUT))
					got = user32.GetRawInputData(lparam, RID_INPUT, ctypes.byref(raw), ctypes.byref(size), ctypes.sizeof(RAWINPUTHEADER))
					if got and got != 0xFFFFFFFF and raw.header.dwType == RIM_TYPEMOUSE:
						if self.on_mouse:
							self.on_mouse()
					elif got and got != 0xFFFFFFFF and raw.header.dwType == RIM_TYPEKEYBOARD:
						vk = raw.keyboard.VKey
						if raw.keyboard.Flags & RI_KEY_BREAK:
							self.tracker.key_up(vk)
						else:
							self.tracker.key_down(vk)
							if self.on_key_down:
								self.on_key_down(vk)
				except Exception:
					pass
			return user32.DefWindowProcW(hwnd, msg, wparam, lparam)
