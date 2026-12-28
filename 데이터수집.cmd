@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\list.ps1" -Collect
pause
