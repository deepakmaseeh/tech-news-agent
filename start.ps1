$ErrorActionPreference = 'Stop'
if (-not (Test-Path '.env')) { throw 'Missing .env. Run .\install.ps1 and configure Telegram credentials.' }
if (-not (Test-Path 'node_modules')) { throw 'Dependencies are missing. Run npm install first.' }
npm run dev
