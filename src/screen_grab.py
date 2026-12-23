"""A small part of the screen, fast: only that part is copied (about 9 ms), where ImageGrab copies the whole desktop first
(about 200 ms with two monitors). Windows only."""
import os
import struct

from PIL import Image

if os.name == "nt":
	import ctypes
	from ctypes import wintypes as wt

	SRCCOPY = 0x00CC0020
	user32, gdi32 = ctypes.WinDLL("user32"), ctypes.WinDLL("gdi32")
	user32.GetDC.restype, user32.GetDC.argtypes = wt.HDC, [wt.HWND]
	user32.ReleaseDC.argtypes = [wt.HWND, wt.HDC]
	gdi32.CreateCompatibleDC.restype, gdi32.CreateCompatibleDC.argtypes = wt.HDC, [wt.HDC]
	gdi32.CreateCompatibleBitmap.restype, gdi32.CreateCompatibleBitmap.argtypes = wt.HBITMAP, [wt.HDC, ctypes.c_int, ctypes.c_int]
	gdi32.SelectObject.restype, gdi32.SelectObject.argtypes = wt.HGDIOBJ, [wt.HDC, wt.HGDIOBJ]
	gdi32.DeleteObject.argtypes, gdi32.DeleteDC.argtypes = [wt.HGDIOBJ], [wt.HDC]
	gdi32.BitBlt.argtypes = [wt.HDC] + [ctypes.c_int] * 4 + [wt.HDC, ctypes.c_int, ctypes.c_int, wt.DWORD]
	gdi32.GetDIBits.argtypes = [wt.HDC, wt.HBITMAP, wt.UINT, wt.UINT, ctypes.c_void_p, ctypes.c_void_p, wt.UINT]


def grab(rect):
	"""The screen inside rect (left, top, right, bottom) as an RGB picture. Raises OSError when Windows gives none."""
	left, top, right, bottom = rect
	width, height = right - left, bottom - top
	screen = user32.GetDC(None)
	memory = gdi32.CreateCompatibleDC(screen)
	bitmap = gdi32.CreateCompatibleBitmap(screen, width, height)
	try:
		old = gdi32.SelectObject(memory, bitmap)
		copied = gdi32.BitBlt(memory, 0, 0, width, height, screen, left, top, SRCCOPY)
		gdi32.SelectObject(memory, old)
		header = struct.pack("<IiiHHIIiiII", 40, width, -height, 1, 32, 0, 0, 0, 0, 0, 0)  # minus: rows from the top
		data = ctypes.create_string_buffer(width * height * 4)
		if not copied or gdi32.GetDIBits(memory, bitmap, 0, height, data, header, 0) != height:
			raise OSError("No picture of the screen")
		return Image.frombuffer("RGB", (width, height), data, "raw", "BGRX", 0, 1)
	finally:
		gdi32.DeleteObject(bitmap)
		gdi32.DeleteDC(memory)
		user32.ReleaseDC(None, screen)
