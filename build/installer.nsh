!include "getProcessInfo.nsh"
Var pid

!macro customCheckAppRunning
  !insertmacro _CHECK_APP_RUNNING

  # Ensure the native AudioBridge helper is terminated before replacing or removing files
  DetailPrint `Stopping "AudioBridge.exe" if running...`
  Push $0
  !ifdef INSTALL_MODE_PER_ALL_USERS
    nsExec::Exec `taskkill /F /IM "AudioBridge.exe"`
  !else
    nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill /F /IM "AudioBridge.exe" /FI "USERNAME eq %USERNAME%"`
  !endif
  Pop $0
  Pop $0
  Sleep 300
!macroend
