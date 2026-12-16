; IRNIX OS (Windows Edition) — NSIS Custom Installer Macros
; Preserves user preferences, backups, and activation tokens across upgrades
; and recovers cleanly if a prior installation was interrupted.

!include "WinVer.nsh"

!macro customInit
  ; Require Windows 10 (build 10240) or Windows 11
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP|MB_OK "IRNIX OS requires Windows 10 or Windows 11 (64-bit)."
    Abort
  ${EndIf}

  ; Recover interrupted prior install staging state if present
  IfFileExists "$INSTDIR\.irnix-install-staging\*.*" 0 +3
    RMDir /r "$INSTDIR\.irnix-install-staging"

  IfFileExists "$APPDATA\irnix-os-windows\install-lock.tmp" 0 +2
    Delete "$APPDATA\irnix-os-windows\install-lock.tmp"

  ; Snapshot user configuration before upgrade overwrites app binaries
  IfFileExists "$APPDATA\irnix-os-windows\preferences.json" 0 +4
    CreateDirectory "$APPDATA\irnix-os-windows\upgrade-safety"
    CopyFiles /SILENT "$APPDATA\irnix-os-windows\preferences.json" "$APPDATA\irnix-os-windows\upgrade-safety\preferences.pre-upgrade.json"
!macroend

!macro customInstall
  CreateDirectory "$APPDATA\irnix-os-windows"
  CreateDirectory "$APPDATA\irnix-os-windows\backups"
  WriteRegStr HKCU "Software\IRNIX-SHUT\IRNIX-OS" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\IRNIX-SHUT\IRNIX-OS" "AppVersion" "${VERSION}"
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\IRNIX-SHUT\IRNIX-OS"
  ; Note: AppData preferences and user backups in $APPDATA\irnix-os-windows are preserved intentionally
  ; via deleteAppDataOnUninstall=false so users never lose IRNIX configuration backups on reinstall.
!macroend
