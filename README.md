# Starboard

A free second screen and in-game overlay for Star Citizen on Windows. The setup files are under [Releases](../../releases/latest), and the code is here too: see [DEVELOPMENT.md](DEVELOPMENT.md).

**This is an unofficial Star Citizen app, not affiliated with the Cloud Imperium group of companies.** Starboard is an independent project, neither endorsed nor supported by Roberts Space Industries or Cloud Imperium Games.

![Starboard's Info page during the demo flight: ship, vitals, shields and warnings change live](media/demo.gif)

**Four designs, nine colour themes:**

![One Info page in five slices: Glass, Hologram, Terminal, Clean and Hologram again, each in another colour](media/designs.png)

**Arrange the overlay** on a preview of your screen:

![The Overlay page with panels placed on a preview of the screen](media/overlay.png)

**See where you are** on the map, with your quantum jumps:

![The Map page: the Stanton system with the last known place](media/map.png)

**Look back** at your play sessions:

![The History page: a session with its graph and events](media/history.png)

All pictures show the app itself with its built-in demo playing. The game icons in them belong to Cloud Imperium; Starboard doesn't include them, it takes them from your own installation.

## What it does
- Shows live information about you and your ship from the game's official telemetry interface, in four designs and nine colour themes.
- Lets you arrange the info pages yourself, and combine several tiles into one.
- Has a map of Stanton, Pyro and Nyx with the last place the game named.
- Keeps a history of your play sessions on your PC, with graphs, kills, contracts, jumps and money, and a list of the blueprints you received.
- Gives you button pages, on your PC or on a phone or tablet in your home network. Every action is one you press yourself.
- Fills a touchscreen such as the Corsair Xeneon Edge with your buttons, your info tiles, or both side by side.
- Shows an overlay over the game that you arrange yourself. It starts and closes with the game.
- Has a demo that plays a made-up flight, so you can look around without the game, and a short tour.

## What to know first
- Windows 10 or 11, 64-bit, and Star Citizen with telemetry turned on in its settings.
- The setup file isn't signed, so Windows may warn that the publisher is unknown.
- Windows asks for admin rights to install, to update, and once for the overlay, which needs them to notice your key presses while the game is active.
- Early version: expect rough edges.

## Your data
**Starboard doesn't share your data with anyone.** Nothing is collected, and there are no accounts, ads or tracking.
- Game data, settings and pictures of your screen stay on your PC. Only devices you connect yourself, such as your phone, can show your game data.
- The only thing Starboard contacts on the internet is GitHub: it asks for new versions when it starts and every six hours, and downloads updates from there. It sends no game data, but GitHub sees your IP address, as with any website.
- Settings are in `%APPDATA%\Starboard`. Uninstalling leaves them there; delete that folder to remove them.

## What Starboard reads
- **The game's telemetry:** the game's official interface for tools like this one. Your telemetry passphrase is stored in Starboard's settings on your PC.
- **Your screen:** when the features that need it are on, Starboard looks at the game's picture on your screen for the mining scan, the VTOL symbol and an open mobiGlas. These looks aren't saved. A picture is only saved when you take one yourself, for setting up the overlay or the scan areas.
- **Your play sessions:** Starboard saves flight values (speed, height, climb, heading, G) and events such as take-off, landing, quantum travel, ships destroyed, contracts and balance changes on your PC, for graphs and lists. Names of other players are only saved for destroyed ships: whose ship it was, and who destroyed it. The History section shows them and can delete single sessions. You can switch this off, limit its size or delete everything in Settings, History.
- **Your blueprints:** Starboard reads which blueprints you received from the game's logs and keeps the list on your PC (blueprints.json, with a backup copy), also when you delete the history or reinstall the game.
- **Where you were:** for the map, Starboard keeps the last places the game named on your PC.
- **The game's log:** the first line of `Game.log` and of its older copies, to know how long you have played. While you play, also the new lines of `Game.log`, for the ships destroyed by you and near you, your own ship losses and your contracts. After a start, Starboard also looks through the older copies of the last two weeks for destroyed ships in your saved sessions. A bounty is only saved as "Bounty".
- **The game's files:** icons, the HUD font, a few visor graphics and the places for the map are copied from your own installation during setup.
- **Key presses:** while the overlay runs, Windows reports key presses to it, for its own keys (F9 and F10, you can change them in Settings), the camera key and the AFK timer. They are not stored or sent.

Game files are only ever read, never changed. An action in the game only happens when you press its button.

## Install
Download `Starboard-Setup-<version>.exe` from [Releases](../../releases/latest) and run it. Later versions show up in Starboard itself, which asks before it installs them. What's new in each version is on the [Releases](../../releases) page.

## Help and privacy questions
Open an [issue](../../issues), or write to [d4ngrs.starboard@gmail.com](mailto:d4ngrs.starboard@gmail.com), for example for anything private. Please never send or post your passphrase or your device link.

## Open source software
Starboard is built with open source software. Thank you to everyone who works on it. The main parts:

| Software | Licence |
|---|---|
| [Electron](https://www.electronjs.org/) | MIT |
| [Python](https://www.python.org/) | PSF |
| [FastAPI](https://fastapi.tiangolo.com/), [Pydantic](https://docs.pydantic.dev/) | MIT |
| [Uvicorn](https://www.uvicorn.org/), [websockets](https://websockets.readthedocs.io/), [Protocol Buffers](https://protobuf.dev/) | BSD-3-Clause |
| [gRPC](https://grpc.io/) | Apache-2.0 |
| [Pillow](https://python-pillow.github.io/) | MIT-CMU |

The game connection uses the Star Citizen SDK by Cloud Imperium Games, under the Star Citizen Developer Terms and Licence. The full licence texts of the software above, the SDK and the smaller parts come with the app: `resources\licenses` in the folder you installed it to, and Electron's own files next to `Starboard.exe`.

## Licence and terms
Starboard's own code is under the [MIT licence](LICENSE): you may use, change and share it. Some parts belong to others and keep their own terms:
- `proto/` and the code generated from it in `gen/`: the [Star Citizen Developer Terms and Licence](proto/LICENSE), which only allows free Star Citizen projects. Starboard needs these files to talk to the game.
- `src/web/fonts/`: the Orbitron font, under the [SIL Open Font License](src/web/fonts/Orbitron-OFL.txt).
- The "Made by the Community" badge: from the official Star Citizen Fankit, not covered by the MIT licence.

Starboard is free and comes as it is, without warranty, as far as the law allows. Using it is your own decision: Cloud Imperium Games hasn't reviewed or approved it.

## Disclaimer & Legal Notice
<img src="src/web/made-by-the-community.png" width="96" height="96" alt="Star Citizen: Made by the Community">

This is an unofficial Star Citizen app, not affiliated with the Cloud Imperium group of companies. All content on this project not authored by its host or users are property of their respective owners.

Starboard is not endorsed by or affiliated with the Cloud Imperium or Roberts Space Industries group of companies. All game content and materials are copyright Cloud Imperium Rights LLC and Cloud Imperium Rights Ltd. Star Citizen®, Squadron 42®, Roberts Space Industries®, and Cloud Imperium® are registered trademarks of Cloud Imperium Rights LLC. All rights reserved.

### Game Assets & Local Extraction
- **No Bundled Game Files:** Starboard does not include, host, or redistribute any copyrighted icons, fonts, textures, or assets belonging to Cloud Imperium Games or its third-party licensors. The only exception is the official "Made by the Community" badge from the Star Citizen Fankit.
- **Local Read-Only Access:** Visual assets and fonts displayed within the interface are read locally on your device from your own existing Star Citizen installation (`Data.p4k`) for personal display purposes only.
- **Non-Commercial:** Starboard is completely free, open to all users, and is not monetized in any way.

Official site: [robertsspaceindustries.com](https://robertsspaceindustries.com/)
