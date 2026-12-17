$ErrorActionPreference = 'Stop'
if (-not (Test-Path '.env')) { throw 'Create .env first by copying .env.example.' }
$line = Get-Content '.env' | Where-Object { $_ -match '^TELEGRAM_BOT_TOKEN=' } | Select-Object -First 1
$token = ($line -replace '^TELEGRAM_BOT_TOKEN=', '').Trim()
if (-not $token) { throw 'Set TELEGRAM_BOT_TOKEN in .env first.' }
Write-Host '1. Open your bot in Telegram and send it /start.' -ForegroundColor Cyan
Write-Host '2. Press Enter here after sending the message.'
Read-Host | Out-Null
$result = Invoke-RestMethod -Uri "https://api.telegram.org/bot$token/getUpdates" -Method Get
$updates = @($result.result)
$ids = $updates | ForEach-Object { $_.message.from.id } | Where-Object { $_ } | Select-Object -Unique
if (-not $ids) { throw 'No private message update found. Send /start to the bot and run this script again.' }
Write-Host 'Telegram numeric user IDs found:' -ForegroundColor Green
$ids | ForEach-Object { Write-Host $_ }
Write-Host 'Copy your ID into TELEGRAM_ALLOWED_USER_ID in .env. The application will receive the pending /start update when it starts.'
