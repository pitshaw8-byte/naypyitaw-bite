@echo off
setlocal
cd /d "%~dp0"
set "NODE=node"
for /f "delims=" %%x in ('powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server.mjs|start.mjs' -and $_.ExecutablePath -like '*WindowsApps\OpenAI.CodexPrimaryRuntime*\dependencies\node\bin\node.exe' } | Select-Object -First 1 -ExpandProperty ExecutablePath"') do if exist "%%x" set "NODE=%%x"
echo Keep this window open for SHWE family HTTPS. Close it to disconnect.
"%NODE%" family-https.mjs
pause
