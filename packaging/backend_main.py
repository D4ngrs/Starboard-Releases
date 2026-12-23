"""The installed app's Python side, one program for both parts (app/backend.js starts it):
	starboard-backend.exe server [--mock] [--port N]
	starboard-backend.exe hud [--no-elevate ...]
	starboard-backend.exe scan  (started by the server, see src/scanner.py)
"""
import sys


def main(argv=None):
	argv = list(sys.argv[1:] if argv is None else argv)
	part = argv[0] if argv else ""
	if part == "server":
		from src import app_paths
		if sys.stderr is None:  # started without a console or a pipe: keep the output, uvicorn needs a stream
			sys.stdout = sys.stderr = open(app_paths.logs_dir() / "server.log", "a", encoding="utf-8", buffering=1)
		import src.server
		src.server.main(argv[1:])
	elif part == "hud":
		import src.hud_overlay
		src.hud_overlay.main(argv[1:])
	elif part == "scan":
		import src.scanner
		src.scanner.main(argv[1:])
	else:
		raise SystemExit("usage: starboard-backend server|hud|scan")


if __name__ == "__main__":
	main()
