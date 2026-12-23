// The HUD's scheduled task "Starboard HUD" (spec 2026-12-21-desktop-app-design.md, Elevation, after the user's switch
// to "only the HUD runs as administrator"): registered once with one UAC prompt; after that the normal app starts the
// HUD as administrator with "schtasks /Run", without asking. Starboard itself runs with normal rights, so hotkey tools
// (Lightshot, push-to-talk) and drag and drop keep working while its window is active.
const { execFile } = require("node:child_process");

const HUD_TASK = "Starboard HUD";  // the source folder's
const INSTALLED_TASK = "Starboard Overlay";  // the installed app's own (packaging/installer.nsh removes it)
let task = HUD_TASK;
const useTask = name => { task = name; };

const queryArgs = () => ["/Query", "/TN", task];
const runArgs = () => ["/Run", "/TN", task];
const endArgs = () => ["/End", "/TN", task];

const ps = value => `'${String(value).replace(/'/g, "''")}'`;  // a PowerShell single-quoted string

// The PowerShell that registers the task for the current user, highest rights, no time limit.
function registerScript({ cmd, args, cwd }) {
	const argument = args.map(arg => `"${arg}"`).join(" ");
	return [
		`$action = New-ScheduledTaskAction -Execute ${ps(cmd)} -Argument ${ps(argument)} -WorkingDirectory ${ps(cwd)}`,
		"$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name",
		"$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest",
		"$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 0)",
		`Register-ScheduledTask -TaskName ${ps(task)} -Action $action -Principal $principal -Settings $settings -Force | Out-Null`,
	].join("; ");
}

const unregisterScript = () => `Unregister-ScheduledTask -TaskName ${ps(task)} -Confirm:$false`;

// For powershell -EncodedCommand (no quoting of paths with spaces or quotes on the command line).
const encodeCommand = script => Buffer.from(script, "utf16le").toString("base64");

// run(cmd, args) -> Promise<exit code>
function runCommand(cmd, args) {
	return new Promise(resolve => execFile(cmd, args, { windowsHide: true }, error => resolve(error ? (error.code ?? 1) : 0)));
}

async function exists(run = runCommand) {
	return (await run("schtasks", queryArgs())) === 0;
}

// An elevated PowerShell (one UAC prompt) runs `script` and is waited for. Rejects when declined or failed.
async function elevatedPowerShell(script, run = runCommand) {
	const inner = `-NoProfile -WindowStyle Hidden -EncodedCommand ${encodeCommand(script)}`;
	const outer = `$p = Start-Process -FilePath powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList ${ps(inner)}; exit $p.ExitCode`;
	const code = await run("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", outer]);
	if (code !== 0) throw new Error("Admin rights declined or the task could not be registered");
}

async function register(spec, run = runCommand) {
	await elevatedPowerShell(registerScript(spec), run);
	return exists(run);
}

async function unregister(run = runCommand) {
	await elevatedPowerShell(unregisterScript(), run);
	return !(await exists(run));
}

const runTask = (run = runCommand) => run("schtasks", runArgs());
const endTask = (run = runCommand) => run("schtasks", endArgs());

// Without the task: start the HUD once as administrator (UAC prompt). Rejects when declined.
async function startElevated({ cmd, args, cwd }, run = runCommand) {
	const list = args.map(arg => `"${arg}"`).join(" ");
	const command = `Start-Process -FilePath ${ps(cmd)} -ArgumentList ${ps(list)} -WorkingDirectory ${ps(cwd)} -Verb RunAs -WindowStyle Hidden`;
	const code = await run("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", command]);
	if (code !== 0) throw new Error("Admin rights declined");
}

// Windows blocks other devices from reaching Starboard until a rule allows it. Only the home network, only this port.
const FIREWALL_RULE = "Starboard (tablet and phone)";
const firewallQuery = () => ["advfirewall", "firewall", "show", "rule", `name=${FIREWALL_RULE}`];
const firewallScript = port => [
	"$ErrorActionPreference = 'Stop'",
	`Get-NetFirewallRule -DisplayName ${ps(FIREWALL_RULE)} -ErrorAction SilentlyContinue | Remove-NetFirewallRule`,
	`New-NetFirewallRule -DisplayName ${ps(FIREWALL_RULE)} -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${Number(port)} -RemoteAddress LocalSubnet -Profile Any | Out-Null`,
].join("; ");
const networkAllowed = async (run = runCommand) => (await run("netsh", firewallQuery())) === 0;

/** One UAC prompt, answered by the user. -> whether the rule is there. */
async function allowNetwork(port, run = runCommand) {
	await elevatedPowerShell(firewallScript(port), run);
	return networkAllowed(run);
}

// A new version's setup file: silent, into the same folder, keeping settings and shortcuts, and it opens Starboard
// again. One UAC prompt. NSIS only sees its switches without quotes.
const installerScript = file => `Start-Process -FilePath ${ps(file)} -ArgumentList '--updated /S --force-run' -Verb RunAs`;

// Resolves once the installer runs, rejects when declined.
async function startInstaller(file, run = runCommand) {
	const code = await run("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-EncodedCommand", encodeCommand(`$ErrorActionPreference = 'Stop'; ${installerScript(file)}`)]);
	if (code !== 0) throw new Error("Windows wasn't given permission");
}

module.exports = {
	FIREWALL_RULE, firewallScript, networkAllowed, allowNetwork,
	HUD_TASK, INSTALLED_TASK, useTask, queryArgs, runArgs, endArgs, registerScript, unregisterScript, encodeCommand,
	exists, register, unregister, runTask, endTask, startElevated, runCommand,
	installerScript, startInstaller,
};
