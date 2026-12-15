@echo off
rem Double-click to install BattleCity on a new hosting (reads deploy.env next to this folder's parent).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-hosting.ps1" %*
echo.
pause
