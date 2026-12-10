@echo off
chcp 65001 >nul
setlocal
title POSE / LAB
cd /d "%~dp0pose-studio"
if errorlevel 1 goto missing_project
if not exist package.json goto missing_project

where node.exe >nul 2>&1
if errorlevel 1 goto missing_node
where npm.cmd >nul 2>&1
if errorlevel 1 goto missing_node

if /i "%~1"=="--check" (
  echo POSE / LAB: launcher paths, Node.js and npm are OK.
  exit /b 0
)

echo Проверяю, запущена ли студия...
node -e "fetch('http://127.0.0.1:5173/api/assistant/status',{signal:AbortSignal.timeout(10000)}).then(r=>r.json()).then(s=>process.exit(s.provider==='Codex'?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  echo Студия уже работает. Открываю браузер...
  start "" "http://127.0.0.1:5173/"
  exit /b 0
)

if not exist node_modules\vite\bin\vite.js (
  echo Устанавливаю компоненты. При первом запуске нужен интернет...
  call npm.cmd ci
  if errorlevel 1 goto install_failed
)

echo.
echo Запускаю POSE / LAB: http://127.0.0.1:5173/
echo Браузер откроется автоматически.
echo Оставь это окно открытым, пока работаешь в студии.
echo Чтобы остановить студию, нажми Ctrl+C или закрой это окно.
echo.
call npm.cmd run dev -- --open
if errorlevel 1 goto launch_failed
exit /b 0

:missing_project
echo Не найдена папка pose-studio рядом с этим BAT-файлом.
goto failed
:missing_node
echo Не найден Node.js или npm. Установи Node.js LTS с https://nodejs.org/
echo После установки запусти этот файл ещё раз.
goto failed
:install_failed
echo Не удалось установить компоненты. Проверь интернет и сообщение выше.
goto failed
:launch_failed
echo Студия не запустилась. Проверь сообщение выше.
echo Если порт 5173 занят другой программой, сначала останови её.
:failed
echo.
pause
exit /b 1
