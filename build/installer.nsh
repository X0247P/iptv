; Beim Entfernen fragen, ob auch Zugang, Listen, Favoriten und Verlauf gelöscht werden.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION "Auch Zugangsdaten, Listen, Favoriten und Verlauf von diesem PC löschen?" /SD IDNO IDNO keep
      RMDir /r "$APPDATA\IPTV"
      RMDir /r "$APPDATA\Testbild"
    keep:
  ${endIf}
!macroend
