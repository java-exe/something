# One-time setup for the Mazed Percept-1 voice agent (Python 3.10+ needed).
# Run:  powershell -ExecutionPolicy Bypass -File percept\setup.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv\Scripts\python.exe')) { python -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
Write-Host 'Done. start.ps1 now starts the Percept-1 agent when .env has the Mazed and LiveKit keys.' -ForegroundColor Green
