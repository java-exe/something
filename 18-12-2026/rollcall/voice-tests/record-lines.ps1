# Records the demo callers' lines with real voices, one WAV per line, into voice-tests\lines\.
# Press Enter to start a line, speak it naturally, press Enter to stop. Silence at both ends is trimmed.
# Run:  powershell -ExecutionPolicy Bypass -File voice-tests\record-lines.ps1   (add -Only witness to redo one line)
param([string]$Only = '')
$ErrorActionPreference = 'Continue'
$ffmpeg = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
if (-not $ffmpeg) { $ffmpeg = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName }
$mic = (cmd /c "`"$ffmpeg`" -hide_banner -list_devices true -f dshow -i dummy 2>&1" | Select-String '"(.+)" \(audio\)' | Select-Object -First 1).Matches[0].Groups[1].Value
$out = Join-Path $PSScriptRoot 'lines'; New-Item -ItemType Directory -Force $out | Out-Null

$lines = [ordered]@{
  driver   = @('VAN DRIVER (speaks first)', "Hi, it's the van driver. I'm at Praterstern, on my way to pick someone up at Schuettauplatz.")
  witness  = @('WITNESS at Mexikoplatz (sound shocked)', "Hi! The big bridge near Mexikoplatz, the Reichsbruecke... it's gone. It just fell into the river, there are cars in the water!")
  resident = @('RESIDENT at Schuettauplatz (calm, a bit unsure)', "Um, actually, I'm looking at the Reichsbruecke from my window right now, and honestly... it looks totally fine to me.")
  teacher  = @('TEACHER at WU Campus (urgent)', "We're at the WU campus with twenty kids, and we need to get out of here. The water is coming in.")
  bus      = @('BUS DRIVER at Millennium Tower (helpful)', "Hey, I've got a bus here at the Millennium Tower. I can drive people if you need me.")
  confirm  = @('VAN DRIVER, second line', "Okay, got it. I'll take the Brigittenauer Bruecke instead.")
}
Write-Host "Microphone: $mic`n" -ForegroundColor DarkGray
foreach ($k in $lines.Keys) {
  if ($Only -and $k -ne $Only) { continue }
  $role, $text = $lines[$k]
  Write-Host "`n$role" -ForegroundColor Cyan
  Write-Host "  $text`n" -ForegroundColor White
  Read-Host 'Press Enter, then speak' | Out-Null
  $raw = Join-Path $out "$k.raw.wav"
  $p = New-Object System.Diagnostics.Process
  $p.StartInfo.FileName = $ffmpeg
  $p.StartInfo.Arguments = "-hide_banner -loglevel error -nostats -y -f dshow -i audio=`"$mic`" -ac 1 -ar 48000 -sample_fmt s16 `"$raw`""
  $p.StartInfo.UseShellExecute = $false; $p.StartInfo.RedirectStandardInput = $true
  $null = $p.Start()
  Write-Host '  RECORDING... press Enter when you are done.' -ForegroundColor Red
  Read-Host | Out-Null
  $p.StandardInput.Write('q'); $p.WaitForExit()
  $wav = Join-Path $out "$k.wav"
  & $ffmpeg -hide_banner -loglevel error -y -i $raw -af "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.15,areverse,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.25,areverse,loudnorm=I=-18:TP=-2,aresample=48000" -ac 1 -ar 48000 -sample_fmt s16 $wav
  Remove-Item $raw
  $len = [math]::Round((Get-Item $wav).Length / 96000, 1)
  Write-Host "  Saved $k.wav ($len s). Listen: start $wav" -ForegroundColor Green
}
Write-Host "`nDone. Redo any line with:  -Only <name>" -ForegroundColor Cyan
