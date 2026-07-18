[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F-]{36}$')]
    [string]$SessionId
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$SessionRoot = Join-Path $HOME '.codex\sessions'
$DestDir = Join-Path $Root 'logs\raw-codex'

if (-not (Test-Path -LiteralPath $SessionRoot -PathType Container)) {
    throw "Codex session directory not found: $SessionRoot"
}

$matches = @(Get-ChildItem -LiteralPath $SessionRoot -Recurse -File -Filter "*$SessionId*.jsonl")
if ($matches.Count -ne 1) {
    throw "Expected exactly one source JSONL for $SessionId; found $($matches.Count)."
}
$Source = $matches[0]

# An active Codex session keeps the source file locked. Refuse an intermediate snapshot.
try {
    $probe = [System.IO.File]::Open($Source.FullName, 'Open', 'Read', 'None')
    $probe.Dispose()
} catch {
    throw "The session JSONL is still active or locked. Exit Codex completely, then run again. Source: $($Source.FullName)"
}

$secretPatterns = @(
    'sk-[A-Za-z0-9_-]{20,}',
    'gh[pousr]_[A-Za-z0-9]{20,}',
    'github_pat_[A-Za-z0-9_]{20,}',
    '(?i)Bearer\s+[A-Za-z0-9._~+/-]{20,}',
    '(?i)(api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*["'']?[A-Za-z0-9._~+/-]{16,}'
)

$hits = [System.Collections.Generic.List[string]]::new()
$lineNo = 0
foreach ($line in [System.IO.File]::ReadLines($Source.FullName)) {
    $lineNo++
    foreach ($pattern in $secretPatterns) {
        if ($line -match $pattern) {
            $hits.Add("line=$lineNo pattern=$pattern")
        }
    }
}
if ($hits.Count -gt 0) {
    $hits | Select-Object -First 20 | ForEach-Object { Write-Error $_ }
    throw 'Secret-like content detected. The source was not copied or edited. Review privately and do not submit this log.'
}

New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
$Dest = Join-Path $DestDir "$SessionId.jsonl"
$Temp = "$Dest.partial"
Copy-Item -LiteralPath $Source.FullName -Destination $Temp -Force

$sourceHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Source.FullName).Hash
$copyHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Temp).Hash
if ($sourceHash -ne $copyHash) {
    Remove-Item -LiteralPath $Temp -Force
    throw "SHA-256 mismatch. Source=$sourceHash Copy=$copyHash"
}

Move-Item -LiteralPath $Temp -Destination $Dest -Force
$size = (Get-Item -LiteralPath $Dest).Length
$manifest = Join-Path $DestDir 'SHA256SUMS.txt'
"$copyHash  $SessionId.jsonl  $size bytes" | Set-Content -LiteralPath $manifest -Encoding UTF8

Write-Host "RAW_SESSION_FINALIZED" -ForegroundColor Green
Write-Host "Source: $($Source.FullName)"
Write-Host "Copy:   $Dest"
Write-Host "Bytes:  $size"
Write-Host "SHA256: $copyHash"

