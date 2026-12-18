# ROLLCALL in one command: opens a public tunnel, then starts the server with that address.
# Run:  powershell -ExecutionPolicy Bypass -File start.ps1        (Ctrl+C stops both)
# The tunnel uses http2 over port 443, because venue Wi-Fi often blocks the default (QUIC/UDP).
# Options: -World festival (concert story) or flood   -Port 8788   -NoTunnel (no cloudflared)   -PublicUrl https://... (a tunnel you opened yourself, e.g. localhost.run)

param([int]$Port = 8788, [switch]$NoTunnel, [string]$PublicUrl = '', [ValidateSet('flood', 'festival', 'stadium')][string]$World = '')

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
Set-Location $here

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host 'Node is not installed or not on PATH.' -ForegroundColor Red; exit 1 }

# An earlier run whose window was closed may still be running in the background. Stop it first.
$old = Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -eq 'cloudflared.exe' -and $_.CommandLine -match "127\.0\.0\.1:$Port\b") -or
  ($_.Name -eq 'node.exe' -and $_.CommandLine -like "*$here\server.mjs*") -or
  ($_.Name -eq 'python.exe' -and $_.CommandLine -like "*$here\percept\agent.py*")
}
if ($old) {
  $old | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Write-Host "Stopped an earlier ROLLCALL run that was still going ($(@($old).Count) programs)." -ForegroundColor Yellow
  Start-Sleep -Seconds 1
}
$stamp = Get-Date -Format 'HHmmss'

$tunnel = $null
$public = $PublicUrl.Trim().TrimEnd('/')
if ($public) { $NoTunnel = $true }
if (-not $NoTunnel) {
  $cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
  if (-not $cf -and (Test-Path 'C:\Program Files (x86)\cloudflared\cloudflared.exe')) { $cf = 'C:\Program Files (x86)\cloudflared\cloudflared.exe' }
  if (-not $cf) { Write-Host 'cloudflared not found. Install it, or run with -NoTunnel.' -ForegroundColor Red; exit 1 }

  $log = Join-Path $env:TEMP "rollcall-tunnel-$Port-$stamp.log"
  Write-Host 'Opening the public tunnel...'
  $tunnel = Start-Process -FilePath $cf -ArgumentList @('tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', "http://127.0.0.1:$Port") `
    -RedirectStandardError $log -RedirectStandardOutput "$log.out" -WindowStyle Hidden -PassThru

  for ($i = 0; $i -lt 60 -and -not $public; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Path $log) {
      $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($m) { $public = $m.Matches[0].Value }
    }
    if ($tunnel.HasExited) { break }
  }
  if (-not $public) {
    Write-Host "The tunnel did not start. Check the internet connection. Log: $log" -ForegroundColor Red
    if (-not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force }
    exit 1
  }
}

$keys = Get-Content (Join-Path $here 'keys.json') -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
$env:PORT = "$Port"
if ($World) { $env:WORLD = $World }  # festival: the concert on the Donauinsel; flood: the Danube flood
$env:PUBLIC_URL = $public

Write-Host ''
if ($public) {
  Write-Host "Public address: $public" -ForegroundColor Green
  if ($keys) {
    Write-Host "For Mazed:      $public/turn?key=$($keys.call)"
    Write-Host "Phones join:    $public/phone?key=$($keys.call)"
  }
  Write-Host 'The tunnel address changes every time you run this, so update Mazed after a restart.' -ForegroundColor Yellow
}
# The Mazed Percept-1 voice agent starts too, if .env has the Mazed key and a LiveKit project.
$agent = $null
$envText = if (Test-Path (Join-Path $here '.env')) { Get-Content (Join-Path $here '.env') -Raw } else { '' }
$py = Join-Path $here 'percept\.venv\Scripts\python.exe'
$hasVoice = ($envText -match '(?m)^MAZED_API_KEY=\S') -and ($envText -match '(?m)^LIVEKIT_URL=\S') -and ($envText -match '(?m)^LIVEKIT_API_KEY=\S') -and ($envText -match '(?m)^LIVEKIT_API_SECRET=\S')
if ($hasVoice -and (Test-Path $py)) {
  $alog = Join-Path $env:TEMP "rollcall-agent-$Port-$stamp.log"
  $agent = Start-Process -FilePath $py -ArgumentList @((Join-Path $here 'percept\agent.py'), 'start') -WorkingDirectory (Join-Path $here 'percept') `
    -RedirectStandardError $alog -RedirectStandardOutput "$alog.out" -WindowStyle Hidden -PassThru
  Write-Host "Mazed Percept-1 agent: started (log: $alog)" -ForegroundColor Green
} elseif (-not $hasVoice) {
  Write-Host 'Mazed Percept-1 agent: off (needs MAZED_API_KEY, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET in .env)' -ForegroundColor Yellow
} else {
  Write-Host 'Mazed Percept-1 agent: off (run percept\setup.ps1 once first)' -ForegroundColor Yellow
}

Write-Host 'Starting ROLLCALL (Ctrl+C to stop)...'

try {
  node (Join-Path $here 'server.mjs')
} finally {
  if ($agent -and -not $agent.HasExited) { Stop-Process -Id $agent.Id -Force; Write-Host 'Percept-1 agent stopped.' }
  if ($tunnel -and -not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force; Write-Host 'Tunnel closed.' }
}
