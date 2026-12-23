# Publishes the built setup file, which installed copies then offer as an update (app/updater.js).
#   pwsh -File scripts/publish_release.ps1
# Only for a batch worth an update, and when the user says so. The number decides how installed copies offer it:
#   0.X.0  new features: the popup asks once        0.2.X  small fixes: only the card on Home
#   "## 0.2.1 (2027-01-31, important)" in the changelog: a fix that asks too
# What is new comes from src/web/CHANGELOG.md, which the app shows too: write it for users, small things in one line.
# Needs app/dist/Starboard-Setup-<version>.exe (scripts/build_app.ps1) and a signed-in GitHub CLI.
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$repo = "D4ngrs/Starboard-Releases"
$version = (Get-Content "$root\app\package.json" -Raw | ConvertFrom-Json).version
$log = [IO.File]::ReadAllText("$root\src\web\CHANGELOG.md").Replace("`r`n", "`n")
$found = [regex]::Match($log, "(?ms)^## $([regex]::Escape($version)) \(([^)\n]*)\)\n(.+?)(?=^## |\z)")
if (-not $found.Success) { throw "No entry for $version in src/web/CHANGELOG.md" }
$when = $found.Groups[1].Value
if ($when -notmatch '^\d{4}-\d\d-\d\d(, important)?$') { throw "Give $version its date in the changelog, build again, then publish (now: $when)" }
$notes = $found.Groups[2].Value.Trim()
if ($when.EndsWith("important")) { $notes += "`n`n<!-- important -->" }
$file = "$root\app\dist\Starboard-Setup-$version.exe"
if (-not (Test-Path $file)) { throw "Not built: $file" }
if (git -C $root status --porcelain -- app src packaging overlay proto) { throw "Commit first: the setup file must match a commit" }
# A draft until the file is up and right, so no copy ever sees half a release.
gh release create "v$version" $file --repo $repo --title "Starboard $version" --notes $notes --draft
if ($LASTEXITCODE -ne 0) { throw "Not created" }
$digest = gh release view "v$version" --repo $repo --json assets --jq ".assets[0].digest"
if ($digest -ne "sha256:$((Get-FileHash $file).Hash.ToLower())") { throw "The uploaded file differs: the release stays a draft" }
gh release edit "v$version" --repo $repo --draft=false --latest
if ($LASTEXITCODE -ne 0) { throw "Still a draft" }
Write-Host "Published Starboard $version"
