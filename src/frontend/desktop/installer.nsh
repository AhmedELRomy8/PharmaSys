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
!macroend

!macro customUnInstall
  IfFileExists "$INSTDIR\resources\StationSetup.exe" 0 +2
  ExecWait '"$INSTDIR\resources\StationSetup.exe" unschedule'
!macroend
