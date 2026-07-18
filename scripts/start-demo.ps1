[CmdletBinding()]
param([int]$Port = 8792)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Prototype = Join-Path $Root 'prototype'
$Python = Get-Command python -ErrorAction SilentlyContinue
if (-not $Python) { $Python = Get-Command py -ErrorAction SilentlyContinue }
if (-not $Python) { throw 'Python was not found.' }

Set-Location -LiteralPath $Prototype
Write-Host "Demo URL: http://localhost:$Port" -ForegroundColor Cyan
if ($env:TOSSINVEST_CLIENT_ID -and $env:TOSSINVEST_CLIENT_SECRET -and $env:MARKET_DATA_PROVIDER -ne 'yahoo') {
    Write-Host 'Market data: Toss Securities Open API (Yahoo fallback)' -ForegroundColor DarkCyan
} else {
    Write-Host 'Market data: Yahoo Finance public chart (may be delayed)' -ForegroundColor DarkCyan
}
Write-Host 'News: Yahoo Finance public RSS headlines' -ForegroundColor DarkCyan
if (-not $env:OPENAI_API_KEY) {
    Write-Host 'Companion mode: deterministic local fallback' -ForegroundColor Yellow
} else {
    $ModelLabel = if ($env:OPENAI_MODEL) { $env:OPENAI_MODEL } else { 'gpt-5-mini (default)' }
    Write-Host "Companion mode: OpenAI Responses API / $ModelLabel" -ForegroundColor Green
}
Write-Host 'Press Ctrl+C to stop.' -ForegroundColor Yellow
$AppServer = Join-Path $Prototype 'server.py'
if (Test-Path -LiteralPath $AppServer -PathType Leaf) {
    & $Python.Source $AppServer --port $Port --bind 127.0.0.1
} else {
    & $Python.Source -m http.server $Port --bind 127.0.0.1
}
