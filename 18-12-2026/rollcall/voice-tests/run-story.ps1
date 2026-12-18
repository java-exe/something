# Plays the scheduled demo story on the live system: three callers on real Percept-1 calls, with natural voices.
#   0 s   everyone joins     12 s  van driver (caller 2) says where he is
#   30 s  witness (caller 1) says the Reichsbruecke is gone     66 s  resident (caller 3) says it looks fine
# Wildcard phones (any other caller number) can join at any time and say anything.
# Festival (concert on the Donauinsel): shuttle driver (2) at 12 s, festival guest (1) at 30 s, U-Bahn staff (6) at 66 s. Server must run with -World festival.
# Stadium (concert in the Ernst Happel Stadion): fan on the pitch (3) at 12 s, fan in Sector C (5) at 40 s, fan in Sector C (6) at 80 s. Server: -World stadium.
# Run:  powershell -ExecutionPolicy Bypass -File voice-tests\run-story.ps1   (-Fresh to start a new exercise first, -Story festival, -Seconds 150)
param([switch]$Fresh, [int]$Seconds = 150, [ValidateSet('flood', 'festival', 'stadium')][string]$Story = 'flood')
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$py = Join-Path $root 'percept\.venv\Scripts\python.exe'
$lines = Join-Path $PSScriptRoot 'lines'
if ($Story -eq 'stadium') {
  $lines = Join-Path $lines 'stadium'
  if (-not (Test-Path "$lines\knife.wav")) { & $py (Join-Path $PSScriptRoot 'make_voices.py') stadium }
  $plan = @(
    "3|$lines\pitch.wav|12|Someone right next to me just collapsed! He's not moving, I think he's unconscious. We're on the pitch, close to the stage.",
    "5|$lines\knife.wav|40|There's a guy here in Sector C, row 20, and he's got a knife! People are pushing to get away!",
    "6|$lines\phone.wav|80|I'm in Sector C too, row 35. Honestly, I don't see any knife. I think he was just waving his phone.")
} elseif ($Story -eq 'festival') {
  $lines = Join-Path $lines 'festival'
  if (-not (Test-Path "$lines\guest.wav")) { & $py (Join-Path $PSScriptRoot 'make_voices.py') festival }
  $plan = @(
    "2|$lines\driver.wav|12|Hi, it's the shuttle driver. I'm at Mexikoplatz, on my way to pick up the guest in the wheelchair at Copa Beach.",
    "1|$lines\guest.wav|30|The storm just blew a lighting tower onto the Reichsbruecke! The bridge is blocked and people are running everywhere!",
    "6|$lines\staff.wav|66|This is the U-Bahn staff. I'm standing on the Reichsbruecke right now, and it's fine. The cars are moving.")
} else {
  if (-not (Test-Path "$lines\witness.wav")) { & $py (Join-Path $PSScriptRoot 'make_voices.py') }
  $plan = @(
    "2|$lines\driver.wav|12|Hi, it's the van driver. I'm at Praterstern, on my way to pick someone up at Schuettauplatz.",
    "1|$lines\witness.wav|30|Hi! The big bridge near Mexikoplatz, the Reichsbruecke, it's gone. There are cars in the water!",
    "3|$lines\resident.wav|66|Actually, I'm looking at the Reichsbruecke from my window, and it looks totally fine to me.")
}
$callers = $plan | ForEach-Object { $_.Split('|')[0] }
$tmp = Join-Path $env:TEMP "rollcall-story-$(Get-Date -Format HHmmss)"; New-Item -ItemType Directory -Force $tmp | Out-Null
if ($Fresh) {
  node -e "const k=JSON.parse(require('fs').readFileSync('keys.json','utf8'));fetch('http://127.0.0.1:8788/preset?key='+k.admin,{method:'POST'}).then(r=>console.log('New exercise:',r.status))"
}
foreach ($c in $callers) {
  node -e "process.loadEnvFile('.env'); import('./livekit.mjs').then(m=>require('fs').writeFileSync(process.argv[1], JSON.stringify(m.makeJoin(process.argv[2]))))" "$tmp\join$c.json" "$c"
}
Write-Host "Story ($Story) running for $Seconds s. Callers $($callers -join ', ') speak at $(($plan | ForEach-Object { $_.Split('|')[2] }) -join ', ') s." -ForegroundColor Cyan
& $py (Join-Path $PSScriptRoot 'record_calls.py') "$tmp\rec" $Seconds $tmp @plan 2>$null | Select-Object -Last 1
Remove-Item "$tmp\join*.json" -ErrorAction SilentlyContinue
Write-Host "Story done. What the scheduled callers heard: $tmp\rec\events.json" -ForegroundColor Cyan
