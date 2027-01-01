@echo off
setlocal
set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
if not exist "%ADB%" (
 echo Install Android SDK Platform Tools first.
 pause
 exit /b 1
)
curl.exe --fail --silent --max-time 4 http://localhost:43127/health | findstr /C:"SHWE-43127" >nul
if errorlevel 1 (
 echo Start SHWE Local on this laptop first.
 pause
 exit /b 1
)
echo Connect the test phones with USB debugging enabled. Allow this computer on each device.
echo Only port 43127 on authorized USB devices will be forwarded to SHWE Local.
"%ADB%" devices -l
choice /M "Forward SHWE for all authorized USB phones listed above"
if errorlevel 2 exit /b
for /f "tokens=1,2" %%A in ('"%ADB%" devices') do if "%%B"=="device" (
 "%ADB%" -s "%%A" reverse --no-rebind tcp:43127 tcp:43127
)
echo Open http://localhost:43127/ in Chrome on each phone.
echo Keep USB connected. Disconnect USB and disable debugging after testing.
pause
