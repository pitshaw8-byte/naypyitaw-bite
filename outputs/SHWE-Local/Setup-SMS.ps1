$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'SHWE\Accounts'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Write-Host 'SHWE | Twilio Verify - configure a service with 6-digit SMS codes for Myanmar (+95).'
Write-Host 'Nothing is sent during setup. Live requests may incur SMS charges.'
$account=(Read-Host 'Account SID (AC...)').Trim()
$service=(Read-Host 'Verify Service SID (VA...)').Trim()
if($account -notmatch '^AC[0-9a-fA-F]{32}$' -or $service -notmatch '^VA[0-9a-fA-F]{32}$'){throw 'Invalid account or service SID'}
$token=Read-Host 'Auth Token (hidden)' -AsSecureString
if(!$token.Length){throw 'Token required'}
@{TWILIO_ACCOUNT_SID=$account;TWILIO_VERIFY_SERVICE_SID=$service;protectedToken=($token | ConvertFrom-SecureString)} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $dir 'sms-config.json') -Encoding ASCII
Write-Host 'Saved for this Windows user. Return to SHWE and select Send OTP to request an SMS.'
