# Builds Starboard's setup file: app/dist/Starboard-Setup-<version>.exe
# Needs Python with requirements.txt and pyinstaller, and Node.js. Reuses app/'s Electron.
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
function Invoke-Step($name, [scriptblock]$command) {
	Write-Host "== $name"
	& $command
	if ($LASTEXITCODE -ne 0) { throw "$name failed ($LASTEXITCODE)" }
}
Push-Location $root
try {
	Invoke-Step "Telemetry stubs" { python -m grpc_tools.protoc -I proto --python_out=gen --grpc_python_out=gen proto/sc/game/telemetry/v1/api.proto proto/sc/game/telemetry/v1/types.proto }
	Invoke-Step "Backend" { python -m PyInstaller --noconfirm --log-level WARN --distpath dist --workpath build packaging/backend.spec }
	Invoke-Step "Licences" { python packaging/notices.py }
	if (-not (Test-Path app/node_modules/electron/dist/electron.exe)) {
		Invoke-Step "Electron" { npm ci --prefix app }
		Invoke-Step "Electron program" { node app/node_modules/electron/install.js }
	}
	if (-not (Test-Path packaging/node_modules/electron-builder)) { Invoke-Step "electron-builder" { npm ci --prefix packaging } }
	Invoke-Step "Setup file" { node packaging/node_modules/electron-builder/cli.js --win --x64 --projectDir app --config ../packaging/electron-builder.json }
	Get-ChildItem "app/dist/*.exe" | Select-Object Name, @{ n = "MB"; e = { [math]::Round($_.Length / 1MB) } }
} finally {
	Pop-Location
}
