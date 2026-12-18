# ROLLCALL demo: one command from a fresh copy of the repo.
#   powershell -ExecutionPolicy Bypass -File demo.ps1                 (stadium concert, the main demo)
#   powershell -ExecutionPolicy Bypass -File demo.ps1 -World flood    (or festival)
# Opens the live screen. Press "Play story" on it.
#   With Mazed + LiveKit keys in .env: three callers speak on real Percept-1 calls, and phones can join (wildcard-phones.html).
#   Without keys: the same three callers are replayed as text. Same map, same decisions, no voices.
param([ValidateSet('stadium', 'festival', 'flood')][string]$World = 'stadium', [int]$Port = 8788, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Write-Host 'Node.js 22 or newer is needed: https://nodejs.org' -ForegroundColor Red; exit 1 }
$major = [int]((node --version).TrimStart('v').Split('.')[0])
if ($major -lt 22) { Write-Host "Node.js 22 or newer is needed (found $(node --version))." -ForegroundColor Red; exit 1 }

if (-not (Test-Path '.env')) {
  Copy-Item '.env.example' '.env'
  Write-Host 'Made .env from .env.example. Add the Mazed and LiveKit keys there for live voice calls; without them the story is replayed as text.' -ForegroundColor Yellow
}
$envText = Get-Content '.env' -Raw
$voice = ($envText -match '(?m)^MAZED_API_KEY=\S') -and ($envText -match '(?m)^LIVEKIT_URL=\S') -and ($envText -match '(?m)^LIVEKIT_API_KEY=\S') -and ($envText -match '(?m)^LIVEKIT_API_SECRET=\S')
if ($voice -and -not (Test-Path 'percept\.venv\Scripts\python.exe')) {
  Write-Host 'Setting up the Percept-1 voice agent once (Python 3.10+, a few minutes)...' -ForegroundColor Cyan
  & powershell -ExecutionPolicy Bypass -File 'percept\setup.ps1'
}
if ($voice) {
  $env:WORLD = $World
  node make-wildcard-links.mjs | Out-Null
  Write-Host 'Phones: open wildcard-phones.html on this laptop and scan a code (keep it off the projector).' -ForegroundColor Cyan
} else {
  Write-Host 'No voice keys in .env: "Play story" replays the three callers as text.' -ForegroundColor Yellow
}

if (-not $NoBrowser) {
  # Open the live screen once the server is up (it makes keys.json on its first start).
  Start-Job -ArgumentList $PSScriptRoot, $Port -ScriptBlock {
    param($dir, $port)
    for ($i = 0; $i -lt 60; $i++) {
      Start-Sleep -Milliseconds 500
      $kf = Join-Path $dir 'keys.json'
      if (-not (Test-Path $kf)) { continue }
      try { Invoke-WebRequest "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 2 | Out-Null } catch { if (-not $_.Exception.Response) { continue } }
      $admin = (Get-Content $kf -Raw | ConvertFrom-Json).admin
      Start-Process "http://127.0.0.1:$port/?key=$admin"
      break
    }
  } | Out-Null
}
Write-Host "Starting the $World demo. The live screen opens in your browser; press Play story." -ForegroundColor Green
& (Join-Path $PSScriptRoot 'start.ps1') -World $World -Port $Port -NoTunnel
