[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$SessionId = '019f4c20-c415-7f20-bfe9-7e3f431c636f'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

# First preserve the completed Codex source byte-for-byte. This intentionally fails while the session is active.
& (Join-Path $PSScriptRoot 'finalize-session-log.ps1') -SessionId $SessionId

$Raw = Join-Path $Root "logs\raw-codex\$SessionId.jsonl"
$Python = Get-Command python -ErrorAction SilentlyContinue
if (-not $Python) { $Python = Get-Command py -ErrorAction SilentlyContinue }
if (-not $Python) { throw 'Python was not found.' }

# Produce the official v1.0 hook-format upload candidate from the preserved raw file.
# This uses the unmodified official tools/save_log.py bundled by the organizers.
$Payload = @{
    transcript_path = $Raw
    cwd = $Root
    session_id = $SessionId
} | ConvertTo-Json -Compress

$OldEncoding = $OutputEncoding
try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $Payload | & $Python.Source (Join-Path $Root 'tools\save_log.py') --tool codex
    if ($LASTEXITCODE -ne 0) { throw "Official save_log.py exited with $LASTEXITCODE" }
} finally {
    $OutputEncoding = $OldEncoding
}

$Official = Join-Path $Root "logs\codex\$SessionId.jsonl"
if (-not (Test-Path -LiteralPath $Official -PathType Leaf)) {
    throw "Official hook-format log was not created: $Official"
}

$RawHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Raw).Hash
$OfficialHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Official).Hash
$Manifest = Join-Path $Root 'logs\PREPARATION-LOG-MANIFEST.txt'
@(
    "session_id=$SessionId",
    "raw_path=$Raw",
    "raw_bytes=$((Get-Item -LiteralPath $Raw).Length)",
    "raw_sha256=$RawHash",
    "official_hook_path=$Official",
    "official_hook_bytes=$((Get-Item -LiteralPath $Official).Length)",
    "official_hook_sha256=$OfficialHash",
    'official_hook_source=log-hooks.zip v1.0 tools/save_log.py',
    'raw_is_local_provenance=true',
    'official_hook_is_upload_candidate=true'
) | Set-Content -LiteralPath $Manifest -Encoding UTF8

Write-Host 'PREPARATION_SESSION_FINALIZED' -ForegroundColor Green
Write-Host "Raw provenance: $Raw"
Write-Host "Upload candidate: $Official"
Write-Host "Manifest: $Manifest"

