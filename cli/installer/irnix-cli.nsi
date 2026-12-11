!define PRODUCT_NAME "IRNIX SHUT CLI"
!define PRODUCT_VERSION "1.0.0"
!define INSTALL_DIR "$LOCALAPPDATA\IRNIX-SHUT"

Name "${PRODUCT_NAME} ${PRODUCT_VERSION}"
OutFile "..\release\IRNIX-SHUT-CLI-Setup-x64.exe"
InstallDir "${INSTALL_DIR}"
RequestExecutionLevel user

Page directory
Page instfiles

Section "Install CLI"
  SetOutPath "$INSTDIR\bin"
  File "..\release\IRNIX-SHUT-CLI-Portable-x64.exe"
  Rename /REBOOTOK "$INSTDIR\bin\IRNIX-SHUT-CLI-Portable-x64.exe" "$INSTDIR\bin\irnix.exe"
  File "..\release\IRNIX-SHUT-AGY-Portable-x64.exe"
  Rename /REBOOTOK "$INSTDIR\bin\IRNIX-SHUT-AGY-Portable-x64.exe" "$INSTDIR\bin\agy.exe"

  ; Safely append $INSTDIR\bin to User PATH without duplicating entries
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -Command "$$bin = ''$INSTDIR\bin''; $$p = [Environment]::GetEnvironmentVariable(''Path'',''User''); $$segs = @(); if ($$p) { $$segs = ($$p -split '';'') | Where-Object { $$_.Trim() -ne '''' } }; if ($$segs -notcontains $$bin) { [Environment]::SetEnvironmentVariable(''Path'', (($$segs + $$bin) -join '';''), ''User'') }"'
  WriteUninstaller "$INSTDIR\Uninstall-CLI.exe"
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\bin\irnix.exe"
  Delete "$INSTDIR\bin\agy.exe"
  Delete "$INSTDIR\bin\irnix.ps1"
  Delete "$INSTDIR\bin\irnix.cmd"
  Delete "$INSTDIR\bin\agy.cmd"
  Delete "$INSTDIR\bin\agy.ps1"
  RMDir "$INSTDIR\bin"
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -Command "$$bin = ''$INSTDIR\bin''; $$p = [Environment]::GetEnvironmentVariable(''Path'',''User''); if ($$p) { $$segs = ($$p -split '';'') | Where-Object { $$_.Trim() -ne '''' -and $$_ -ne $$bin }; [Environment]::SetEnvironmentVariable(''Path'', ($$segs -join '';''), ''User'') }"'
  Delete "$INSTDIR\Uninstall-CLI.exe"
  RMDir "$INSTDIR"
SectionEnd
