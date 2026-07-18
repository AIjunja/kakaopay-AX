[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $Root
& (Join-Path $PSScriptRoot 'preflight.ps1')
Write-Host "`nStarting Codex in: $Root" -ForegroundColor Cyan
Write-Host 'Approve the workspace Stop hook when Codex asks.' -ForegroundColor Yellow
& codex

