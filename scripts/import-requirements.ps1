[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$SourcePath
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Source = Get-Item -LiteralPath $SourcePath
$RawDir = Join-Path $Root 'intake\raw'
$Working = Join-Path $Root 'intake\REQUIREMENTS-TRANSCRIPT.txt'
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Extension = [IO.Path]::GetExtension($Source.Name)
if ($Extension -notin @('.txt', '.md', '.json', '.jsonl')) {
    throw 'Requirement transcript must be txt, md, json, or jsonl.'
}

$secretPatterns = @(
    'sk-[A-Za-z0-9_-]{20,}',
    'gh[pousr]_[A-Za-z0-9]{20,}',
    'github_pat_[A-Za-z0-9_]{20,}',
    '(?i)Bearer\s+[A-Za-z0-9._~+/-]{20,}',
    '(?i)(api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*["'']?[A-Za-z0-9._~+/-]{16,}'
)

$lineNo = 0
foreach ($line in [IO.File]::ReadLines($Source.FullName)) {
    $lineNo++
    foreach ($pattern in $secretPatterns) {
        if ($line -match $pattern) {
            throw "Secret-like content detected at line $lineNo. The source was not copied or modified."
        }
    }
}

New-Item -ItemType Directory -Force -Path $RawDir | Out-Null
$RawCopy = Join-Path $RawDir ("requirements-$Stamp$Extension")
Copy-Item -LiteralPath $Source.FullName -Destination $RawCopy
$SourceHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Source.FullName).Hash
$RawHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $RawCopy).Hash
if ($SourceHash -ne $RawHash) {
    throw "Raw transcript SHA-256 mismatch. Source=$SourceHash Copy=$RawHash"
}

Copy-Item -LiteralPath $RawCopy -Destination $Working -Force
$WorkingHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Working).Hash
if ($RawHash -ne $WorkingHash) {
    throw "Working transcript SHA-256 mismatch. Raw=$RawHash Working=$WorkingHash"
}

$Manifest = Join-Path $RawDir 'SHA256SUMS.txt'
"$RawHash  $([IO.Path]::GetFileName($RawCopy))  $($Source.Length) bytes" | Add-Content -LiteralPath $Manifest -Encoding UTF8

Write-Host 'REQUIREMENTS_IMPORTED' -ForegroundColor Green
Write-Host "Raw:     $RawCopy"
Write-Host "Working: $Working"
Write-Host "SHA256:  $RawHash"

