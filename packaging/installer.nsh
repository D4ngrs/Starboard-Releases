; Uninstalling also removes what Starboard set up in Windows: the overlay's task (app/tasks.js, INSTALLED_TASK),
; the firewall rule for tablets and phones (FIREWALL_RULE) and the start with Windows. Not when a new version replaces this one (/KEEP_APP_DATA). The user's settings stay.
!macro customUnInstall
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/KEEP_APP_DATA" $R1
  ${if} ${Errors}
    nsExec::Exec `"$SYSDIR\schtasks.exe" /Delete /TN "Starboard Overlay" /F`
    Pop $R1
    nsExec::Exec `"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="Starboard (tablet and phone)"`
    Pop $R1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Starboard"
  ${endIf}
  ClearErrors
!macroend
