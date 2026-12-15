!macro customInit
  InitPluginsDir
  File "/oname=$PLUGINSDIR\StationSetup.exe" "${BUILD_RESOURCES_DIR}\StationSetup.exe"
  ${If} ${Silent}
    ExecWait '"$PLUGINSDIR\StationSetup.exe" silent "$EXEDIR" "$PLUGINSDIR\workstation.json" "$INSTDIR"' $0
  ${Else}
    ExecWait '"$PLUGINSDIR\StationSetup.exe" setup "$EXEDIR" "$PLUGINSDIR\workstation.json" "$INSTDIR"' $0
  ${EndIf}
  ${If} $0 != 0
    SetErrorLevel 4
    Quit
  ${EndIf}
!macroend

!macro customInstall
  CopyFiles /SILENT "$PLUGINSDIR\workstation.json" "$INSTDIR\resources\workstation.json"
  IfFileExists "$INSTDIR\resources\workstation.json" +2 0
  Abort "Could not save workstation activation."
  ${IfNot} ${Silent}
  ${AndIf} ${FileExists} "$PLUGINSDIR\workstation.json.drive"
    DetailPrint "Connecting Google Drive for the signed-in Windows user..."
    System::Call 'kernel32::GetCurrentProcessId() i.r1'
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\resources\StationSetup.exe" "open" "drive-setup $1"
    ; Wait for the user's helper to start, then wait for the account choice and upload.
    StrCpy $2 100
    driveWait:
      System::Call 'kernel32::OpenEventW(i 0x00100000, i 0, w "Local\PharmaSysDrive$1") p.r3'
      ${If} $3 != 0
        System::Call 'kernel32::WaitForSingleObject(p r3, i 1000) i.r4'
        System::Call 'kernel32::CloseHandle(p r3)'
        StrCmp $4 258 driveWait driveDone
      ${EndIf}
      Sleep 150
      IntOp $2 $2 - 1
      IntCmp $2 0 driveMissing driveMissing driveWait
    driveMissing:
      MessageBox MB_OK|MB_ICONINFORMATION "Google Drive setup could not start. Check Backup settings in PharmaSys."
    driveDone:
  ${EndIf}
!macroend

!macro customUnInstall
  IfFileExists "$INSTDIR\resources\StationSetup.exe" 0 +2
  ExecWait '"$INSTDIR\resources\StationSetup.exe" unschedule'
!macroend
