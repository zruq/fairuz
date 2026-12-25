; Puts Fairuz under Open With for PDFs and EPUBs, and takes all of it away with Fairuz.
;
; Not `fileAssociations` of electron-builder: it also writes the default value of `Classes\.pdf`, which
; makes Fairuz the app for every PDF of somebody who has not chosen one, and leaves that value behind.
; Nothing here writes to that value or to what the learner chose. SHELL_CONTEXT is their part of the
; registry, as for all that the installer writes.

!macro openWith EXT
  WriteRegStr SHELL_CONTEXT "Software\Classes\Fairuz.${EXT}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Fairuz.${EXT}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "Fairuz.${EXT}"
  WriteRegStr SHELL_CONTEXT "Software\Fairuz\Capabilities\FileAssociations" ".${EXT}" "Fairuz.${EXT}"
!macroend

; `/ifempty` only means that no key is in it. Its values can be those of another app, whose files would
; not open any more: there is an error only when there is no value at all, the default one included.
!macro deleteEmptyKey KEY
  Push $0
  ClearErrors
  EnumRegValue $0 SHELL_CONTEXT "${KEY}" 0
  ${if} ${Errors}
    DeleteRegKey /ifempty SHELL_CONTEXT "${KEY}"
  ${endIf}
  Pop $0
!macroend

!macro notOpenWith EXT
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Fairuz.${EXT}"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "Fairuz.${EXT}"
  !insertmacro deleteEmptyKey "Software\Classes\.${EXT}\OpenWithProgids"
  !insertmacro deleteEmptyKey "Software\Classes\.${EXT}"
!macroend

; Explorer knows of it right away.
!macro tellExplorer
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customInstall
  !insertmacro openWith pdf
  !insertmacro openWith epub
  ; For Settings, Default apps, where the learner can choose it.
  WriteRegStr SHELL_CONTEXT "Software\Fairuz\Capabilities" "ApplicationName" "Fairuz"
  WriteRegStr SHELL_CONTEXT "Software\Fairuz\Capabilities" "ApplicationDescription" "${APP_DESCRIPTION}"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "Fairuz" "Software\Fairuz\Capabilities"
  !insertmacro tellExplorer
!macroend

!macro customUnInstall
  ; An update takes the old version away first. What the learner chose must find Fairuz all the while.
  ${ifNot} ${isUpdated}
    !insertmacro notOpenWith pdf
    !insertmacro notOpenWith epub
    DeleteRegKey SHELL_CONTEXT "Software\Fairuz\Capabilities"
    !insertmacro deleteEmptyKey "Software\Fairuz"
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "Fairuz"
    ; Windows makes this one when somebody looks for the app of a file by hand.
    DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
    !insertmacro tellExplorer
  ${endIf}
!macroend
