[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F-]{36}$')]
    [string]$SessionId,
    [ValidateRange(1024, 19900000)]
    [int]$MaxChunkBytes = 19000000
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$SessionRoot = Join-Path $HOME '.codex\sessions'
$matches = @(Get-ChildItem -LiteralPath $SessionRoot -Recurse -File -Filter "*$SessionId*.jsonl")
if ($matches.Count -ne 1) { throw "Expected exactly one source JSONL for $SessionId; found $($matches.Count)." }
$Source = $matches[0]

try {
    $probe = [IO.File]::Open($Source.FullName, 'Open', 'Read', 'None')
    $probe.Dispose()
} catch {
    throw "The session is still active or locked. Exit Codex completely before preparing upload logs. Source: $($Source.FullName)"
}

$Python = Get-Command python -ErrorAction SilentlyContinue
if (-not $Python) { $Python = Get-Command py -ErrorAction SilentlyContinue }
if (-not $Python) { throw 'Python was not found.' }

$Payload = @{
    transcript_path = $Source.FullName
    cwd = $Root
    session_id = $SessionId
} | ConvertTo-Json -Compress
$OldEncoding = $OutputEncoding
try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $Payload | & $Python.Source (Join-Path $Root 'tools\save_log.py') --tool codex
    if ($LASTEXITCODE -ne 0) { throw "Official save_log.py exited with $LASTEXITCODE" }
} finally { $OutputEncoding = $OldEncoding }

$Official = Join-Path $Root "logs\codex\$SessionId.jsonl"
if (-not (Test-Path -LiteralPath $Official -PathType Leaf)) {
    throw "Official hook-format log was not created: $Official"
}

& (Join-Path $PSScriptRoot 'split-upload-log.ps1') `
    -SourcePath $Official `
    -SessionId $SessionId `
    -MaxChunkBytes $MaxChunkBytes

Write-Host 'OFFICIAL_CONVERSATION_LOG_PREPARED' -ForegroundColor Green
Write-Host "Official source: $Official"

