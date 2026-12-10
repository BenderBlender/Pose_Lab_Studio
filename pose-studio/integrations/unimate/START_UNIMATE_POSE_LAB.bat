@echo off
chcp 65001 >nul
setlocal
set "POSE_UNIMATE_HOME=%~dp0"
if not exist "%~dp0.venv\Scripts\python.exe" (
  echo UniMate environment not found next to this launcher.
  pause
  exit /b 1
)
if not exist "F:\__ComfyUi_My\01\_Models2\__3D\08_HAELE 3D\START_POSE_LAB.bat" (
  echo POSE LAB project was moved. Update the path inside this BAT file.
  pause
  exit /b 1
)
call "F:\__ComfyUi_My\01\_Models2\__3D\08_HAELE 3D\START_POSE_LAB.bat" %*
