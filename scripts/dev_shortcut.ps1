# Puts "Starboard (development)" on the desktop: Starboard from this folder, with the installed app's settings.
# Starting it closes the installed Starboard and the reverse (app/copies.js). Its icon has an orange dot.
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$icon = "$root\app\icon\starboard-dev.ico"
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath("Desktop")) "Starboard (development).lnk"))
$link.TargetPath = "$root\app\node_modules\electron\dist\electron.exe"
$link.Arguments = "`"$root\app`""
$link.WorkingDirectory = $root
$link.IconLocation = "$icon,0"
$link.Description = "Starboard with the newest changes"
$link.Save()
