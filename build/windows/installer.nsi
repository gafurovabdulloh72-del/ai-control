; AI Suhbat — Windows o'rnatuvchisi (NSIS). release-win.sh chaqiradi:
;   makensis -DVERSION=1.13.5 -DSRC=<papka> -DOUT=<fayl.exe> installer.nsi
; Foydalanuvchi uchun o'rnatiladi (administrator kerak emas): %LOCALAPPDATA%\Programs\AI Suhbat
; Yangilash: yangi o'rnatuvchi eskisining ustidan o'rnatadi (ilova avval o'zi yopiladi, so'ng qayta ochiladi).
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APP "AI Suhbat"
!define EXE "AI Suhbat.exe"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AISuhbat"

Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\AISuhbat" "dir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APP} ${VERSION}"
Icon "${ICON}"
UninstallIcon "${ICON}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP} o'rnatuvchisi"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Abdulloh G'afurov"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "Tayyor"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "AI Suhbat'ni hozir ochish"
!define MUI_FINISHPAGE_TITLE "AI Suhbat o'rnatildi"
!define MUI_FINISHPAGE_TEXT "Tayyor. Ilovani oching, akkaunt bilan kiring va gapiring."
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function CloseApp
  ; Ishlab turgan nusxa fayllarni band qiladi — avval yopamiz (tray'da yashirin bo'lsa ham).
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Pop $0
  Sleep 800
FunctionEnd

Section "Install"
  Call CloseApp
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\AISuhbat" "dir" "$INSTDIR"
  CreateDirectory "$SMPROGRAMS\${APP}"
  CreateShortcut "$SMPROGRAMS\${APP}\${APP}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico"
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Abdulloh G'afurov"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" "$0"
SectionEnd

; Jim (/S) o'rnatishda — ilovadan "Yangilash" bosilganda — o'zi qayta ochiladi.
Function .onInstSuccess
  IfSilent 0 +2
  Exec '"$INSTDIR\${EXE}"'
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Pop $0
  Sleep 500
  Delete "$DESKTOP\${APP}.lnk"
  RMDir /r "$SMPROGRAMS\${APP}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegKey HKCU "Software\AISuhbat"
  ; Xotira va sozlamalar (%APPDATA%\AI Suhbat) saqlanib qoladi — qayta o'rnatsa, hammasi joyida.
SectionEnd
