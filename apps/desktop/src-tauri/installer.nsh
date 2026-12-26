; Legarec among the applications Windows offers for the e-mail addresses (26/12/2026). Offered only: Windows keeps the one in
; use until the person chooses another in « Applications par défaut ».
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\Legarec.mailto" "" "Legarec"
  WriteRegStr SHCTX "Software\Classes\Legarec.mailto" "URL Protocol" ""
  WriteRegStr SHCTX "Software\Classes\Legarec.mailto\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\Legarec.mailto\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Legarec\Capabilities" "ApplicationName" "Legarec"
  WriteRegStr SHCTX "Software\Legarec\Capabilities" "ApplicationDescription" "Les e-mails du cabinet, dans Legarec"
  WriteRegStr SHCTX "Software\Legarec\Capabilities\UrlAssociations" "mailto" "Legarec.mailto"
  WriteRegStr SHCTX "Software\RegisteredApplications" "Legarec" "Software\Legarec\Capabilities"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Legarec"
  DeleteRegKey SHCTX "Software\Legarec\Capabilities"
  DeleteRegKey SHCTX "Software\Classes\Legarec.mailto"
!macroend
