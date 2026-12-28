; Puts Fairuz under Open With for PDFs and EPUBs, and takes all of it away with Fairuz. Then it asks what
; else should go: what the learner has in Fairuz, and the AI tools that it installed.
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

; Never `RMDir /r`: it goes through links to folders, and deletes what is on the other side, whatever that
; is. Here only the link goes. The folder that is asked for is ours, also when it is itself a link to where
; somebody has moved it.
!macro customHeader
  !ifdef BUILD_UNINSTALLER
    Function un.deleteInside
      Exch $R0
      Push $R1
      Push $R2
      FindFirst $R1 $R2 "$R0\*.*"
      ${doWhile} $R2 != ""
        ${if} $R2 != "."
        ${andIf} $R2 != ".."
          Push "$R0\$R2"
          Call un.deletePath
        ${endIf}
        FindNext $R1 $R2
      ${loop}
      FindClose $R1
      Pop $R2
      Pop $R1
      Pop $R0
    FunctionEnd

    Function un.deletePath
      Exch $R0
      Push $R1
      Push $R2
      System::Call 'kernel32::GetFileAttributes(t R0) i .R1'
      ${if} $R1 != -1
        IntOp $R2 $R1 & 0x10 ; a folder
        ${if} $R2 = 0
          Delete "$R0"
        ${else}
          IntOp $R2 $R1 & 0x400 ; a link
          ${if} $R2 = 0
            Push "$R0"
            Call un.deleteInside
          ${endIf}
          RMDir "$R0"
        ${endIf}
      ${endIf}
      Pop $R2
      Pop $R1
      Pop $R0
    FunctionEnd
  !endif
!macroend

; There are errors when something is left.
!macro deleteFolder FOLDER
  Push "${FOLDER}"
  Call un.deleteInside
  RMDir "${FOLDER}"
  ClearErrors
  ${if} ${FileExists} "${FOLDER}\*.*"
    SetErrors
  ${endIf}
!macroend

; An AI tool has no entry under Apps, so whoever got it through Fairuz would not know how to get rid of it.
; Fairuz leaves a file for each one it installed (`setup-service.ts`). The others are the learner's own, and
; nothing asks about those.
;
; Only the program goes. The folder of the company, such as `.codex`, also has chats and the sign-in, which
; other apps may share.
; REST is what is not the program itself.
!macro removeRestOf_claude REST
  !insertmacro deleteFolder "${REST}"
!macroend

!macro removeRestOf_codex REST
  RMDir "$LOCALAPPDATA\Programs\OpenAI\Codex\bin" ; a link
  RMDir "$LOCALAPPDATA\Programs\OpenAI\Codex"
  RMDir "$LOCALAPPDATA\Programs\OpenAI"
  !insertmacro deleteFolder "${REST}"
!macroend

; There is nothing but the program.
!macro removeRestOf_agy REST
  RMDir "$LOCALAPPDATA\agy\bin"
  RMDir "$LOCALAPPDATA\agy"
  ClearErrors
!macroend

; Where the scripts of the companies look first.
!macro folderFrom VARIABLE USUAL INTO
  ReadEnvStr ${INTO} "${VARIABLE}"
  ${if} ${INTO} == ""
    StrCpy ${INTO} "${USUAL}"
  ${endIf}
!macroend

; Everything the learner has is in this one folder, and often nowhere else. $2 has the answer until the AI
; tools are done, because the folder also says which of those are from Fairuz.
!macro askAboutData
  StrCpy $2 "keep"
  ${if} ${FileExists} "$LOCALAPPDATA\Fairuz\*.*"
    ${if} $LANGUAGE == ${LANG_FRENCH}
      StrCpy $0 "Voulez-vous aussi supprimer vos fichiers, vos notes et vos discussions dans Fairuz ?$\r$\n$\r$\nC’est irréversible. Si vous les gardez, vous les retrouverez en réinstallant Fairuz."
    ${elseIf} $LANGUAGE == ${LANG_ARABIC}
      StrCpy $0 "هل تريد أيضًا حذف ملفاتك وملاحظاتك ومحادثاتك في فيروز؟$\r$\n$\r$\nلا يمكن التراجع عن ذلك. وإن أبقيتها فستجدها حين تثبّت فيروز من جديد."
    ${else}
      StrCpy $0 "Do you also want to delete your files, notes and chats in Fairuz?$\r$\n$\r$\nThis can’t be undone. If you keep them, they’ll be there when you install Fairuz again."
    ${endIf}
    ${if} ${Cmd} `MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$0" IDYES`
      StrCpy $2 "delete"
    ${endIf}
  ${endIf}
!macroend

!macro deleteData
  ${if} $2 == "delete"
    ${if} $LANGUAGE == ${LANG_FRENCH}
      StrCpy $1 "Impossible de tout supprimer. Un fichier est peut-être encore ouvert. Fermez-le, puis réessayez."
    ${elseIf} $LANGUAGE == ${LANG_ARABIC}
      StrCpy $1 "تعذّر حذف كل شيء. ربما ما زال أحد الملفات مفتوحًا. أغلقه ثم حاول من جديد."
    ${else}
      StrCpy $1 "Not everything could be deleted. A file may still be open. Close it, then try again."
    ${endIf}
    ${do}
      !insertmacro deleteFolder "$LOCALAPPDATA\Fairuz"
      ${ifNot} ${Errors}
        ${exitDo}
      ${endIf}
    ${loopWhile} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$1" IDRETRY`
  ${endIf}
!macroend

; $0 is the question, $1 what to say when a file is in use.
!macro offerToRemove CLI TOOL AI PROGRAM REST
  ; Somebody can have removed it by hand. A part of it is enough: an install can have failed halfway.
  StrCpy $0 ""
  ${if} ${FileExists} "${PROGRAM}"
  ${orIf} ${FileExists} "${REST}"
    StrCpy $0 "there"
  ${endIf}
  ${if} $0 == "there"
  ${andIf} ${FileExists} "$LOCALAPPDATA\Fairuz\installed-tools\${CLI}"
    ${if} $LANGUAGE == ${LANG_FRENCH}
      StrCpy $0 "Fairuz a aussi installé ${TOOL}, l’application pour ${AI}. Voulez-vous la supprimer aussi ?$\r$\n$\r$\nLes autres applications ne pourront plus l’utiliser non plus. Ses copies de vos discussions et votre connexion restent sur cet ordinateur."
      StrCpy $1 "Impossible de supprimer entièrement ${TOOL}. L’application est peut-être encore ouverte. Fermez-la, puis réessayez."
    ${elseIf} $LANGUAGE == ${LANG_ARABIC}
      StrCpy $0 "ثبّت فيروز أيضًا ${TOOL}، وهو التطبيق الذي يستخدمه مع ${AI}. هل تريد إزالته أيضًا؟$\r$\n$\r$\nلن تستطيع التطبيقات الأخرى استخدامه بعد ذلك. وتبقى على هذا الحاسوب نسخه من محادثاتك وتسجيل دخولك."
      StrCpy $1 "تعذّرت إزالة ${TOOL} بالكامل. ربما ما زال مفتوحًا. أغلقه ثم حاول من جديد."
    ${else}
      StrCpy $0 "Fairuz also installed ${TOOL}, the app it uses for ${AI}. Do you want to remove it too?$\r$\n$\r$\nOther apps won’t be able to use it either. Its copies of your chats and your sign-in stay on this computer."
      StrCpy $1 "${TOOL} couldn’t be removed completely. It may still be open. Close it, then try again."
    ${endIf}
    ${if} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$0" IDYES`
      ${do}
        ClearErrors
        Delete "${PROGRAM}"
        ; While the program is open, all of it stays. Asking for `${Errors}` also clears them.
        ${ifNot} ${Errors}
          !insertmacro removeRestOf_${CLI} "${REST}"
          ${ifNot} ${Errors}
            Delete "$LOCALAPPDATA\Fairuz\installed-tools\${CLI}"
            ${exitDo}
          ${endIf}
        ${endIf}
      ${loopWhile} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$1" IDRETRY`
    ${endIf}
  ${endIf}
!macroend

!macro askWhatElseGoes
  Push $0
  Push $1
  Push $2
  Push $3
  ; The builder makes every uninstall silent once somebody has said yes to it, so `${Silent}` and `/SD` are
  ; no help here. `/S` means that nobody is there to answer.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/S" $1
  ${if} ${Errors}
    !insertmacro askAboutData
    !insertmacro folderFrom XDG_DATA_HOME "$PROFILE\.local\share" $3
    !insertmacro offerToRemove claude "Claude Code" "Claude" "$PROFILE\.local\bin\claude.exe" "$3\claude"
    !insertmacro folderFrom CODEX_HOME "$PROFILE\.codex" $3
    !insertmacro offerToRemove codex "Codex" "ChatGPT" "$LOCALAPPDATA\Programs\OpenAI\Codex\bin\codex.exe" "$3\packages\standalone"
    !insertmacro offerToRemove agy "Antigravity" "Gemini" "$LOCALAPPDATA\agy\bin\agy.exe" "$LOCALAPPDATA\agy\bin\agy.exe"
    RMDir "$LOCALAPPDATA\Fairuz\installed-tools"
    !insertmacro deleteData
  ${endIf}
  ClearErrors
  Pop $3
  Pop $2
  Pop $1
  Pop $0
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
    ; The builder keeps a copy of the whole installer there, for updates.
    !insertmacro deleteFolder "$LOCALAPPDATA\fairuz-updater"
    !insertmacro askWhatElseGoes
  ${endIf}
!macroend
