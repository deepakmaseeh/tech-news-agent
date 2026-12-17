$ErrorActionPreference = 'Stop'
Write-Host 'Local Technology Intelligence Agent - setup' -ForegroundColor Cyan
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js 26 LTS or newer is required. Install the current Node.js LTS release first.' }
$major = [int]((node -p "process.versions.node.split('.')[0]").Trim())
if ($major -lt 26) { throw "Node.js 26 LTS or newer is required. Found: $(node --version)" }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'npm was not found.' }
if (-not (Test-Path '.env')) {
  Copy-Item '.env.example' '.env'
  Write-Host 'Created .env. Add your Telegram bot token and numeric Telegram user ID before starting.' -ForegroundColor Yellow
}
Write-Host 'Installing npm dependencies...' -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
if (Get-Command ollama -ErrorAction SilentlyContinue) {
  Write-Host 'Ollama detected. Pulling the initial Qwen 3.5 2B model...' -ForegroundColor Cyan
  ollama pull qwen3.5:2b
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Model download failed. You can retry later with: ollama pull qwen3.5:2b' }
} else {
  Write-Warning 'Ollama was not found. Install Ollama, then run: ollama pull qwen3.5:2b'
}
Write-Host 'Setup finished. Edit .env, then run: npm run db:check; npm run dev' -ForegroundColor Green
