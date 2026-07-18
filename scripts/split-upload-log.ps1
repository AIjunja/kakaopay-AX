[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$SourcePath,
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F-]{36}$')]
    [string]$SessionId,
    [ValidateRange(128, 19900000)]
    [int]$MaxChunkBytes = 19000000,
    [string]$OutputRoot
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Source = Get-Item -LiteralPath $SourcePath
if (-not $OutputRoot) { $OutputRoot = Join-Path $Root 'logs\upload' }
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$Destination = Join-Path $OutputRoot "$SessionId-$Stamp"
if (Test-Path -LiteralPath $Destination) { throw "Upload destination already exists: $Destination" }

$secretPatterns = @(
    'sk-[A-Za-z0-9_-]{20,}',
    'gh[pousr]_[A-Za-z0-9]{20,}',
    'github_pat_[A-Za-z0-9_]{20,}',
    '(?i)Bearer\s+[A-Za-z0-9._~+/-]{20,}',
    '(?i)(api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*["'']?[A-Za-z0-9._~+/-]{16,}'
)

$hits = [Collections.Generic.List[string]]::new()
$lineNo = 0
foreach ($line in [IO.File]::ReadLines($Source.FullName)) {
    $lineNo++
    foreach ($pattern in $secretPatterns) {
        if ($line -match $pattern) { $hits.Add("line=$lineNo pattern=$pattern") }
    }
}
if ($hits.Count -gt 0) {
    $hits | Select-Object -First 20 | ForEach-Object { Write-Error $_ }
    throw 'Secret-like content detected. No upload chunks were created and the source was not modified.'
}

$Data = [IO.File]::ReadAllBytes($Source.FullName)
if ($Data.Length -eq 0) { throw 'The official conversation log is empty.' }
New-Item -ItemType Directory -Path $Destination -Force | Out-Null

$parts = [Collections.Generic.List[object]]::new()
$offset = 0
$partNumber = 1
while ($offset -lt $Data.Length) {
    $end = [Math]::Min($offset + $MaxChunkBytes, $Data.Length)
    if ($end -lt $Data.Length) {
        $split = $end
        while ($split -gt $offset -and $Data[$split - 1] -ne 10) { $split-- }
        if ($split -eq $offset) {
            throw "A single JSONL line exceeds $MaxChunkBytes bytes. Use the complete-log sharing-link option instead."
        }
        $end = $split
    }
    $length = $end - $offset
    $chunk = [byte[]]::new($length)
    [Array]::Copy($Data, $offset, $chunk, 0, $length)
    $name = "$SessionId.part-{0:D3}.jsonl" -f $partNumber
    $path = Join-Path $Destination $name
    [IO.File]::WriteAllBytes($path, $chunk)
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash
    $parts.Add([pscustomobject]@{ order=$partNumber; file=$name; bytes=$length; sha256=$hash })
    $offset = $end
    $partNumber++
}

$sourceHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Source.FullName).Hash
$incremental = [Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
try {
    foreach ($part in $parts) {
        $bytes = [IO.File]::ReadAllBytes((Join-Path $Destination $part.file))
        $incremental.AppendData($bytes)
    }
    $concatHash = ([BitConverter]::ToString($incremental.GetHashAndReset())).Replace('-', '')
} finally { $incremental.Dispose() }
if ($sourceHash -ne $concatHash) { throw "Concatenated SHA-256 mismatch. Source=$sourceHash Parts=$concatHash" }
if (($parts | Where-Object bytes -gt $MaxChunkBytes).Count -gt 0) { throw 'A chunk exceeded the configured byte limit.' }

$manifest = [ordered]@{
    session_id = $SessionId
    format = 'official log-hooks v1.0 conversation JSONL, split only at LF boundaries'
    source_path = $Source.FullName
    source_bytes = $Source.Length
    source_sha256 = $sourceHash
    max_chunk_bytes = $MaxChunkBytes
    part_count = $parts.Count
    concatenated_sha256 = $concatHash
    byte_for_byte_rejoin_verified = $true
    secret_pattern_scan = 'PASS'
    parts = $parts
}
$manifestPath = Join-Path $Destination 'UPLOAD-MANIFEST.json'
$manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $manifestPath -Encoding UTF8
@(
    'Upload every .jsonl part in ascending part number.',
    'Do not edit, reformat, omit, or reorder the parts.',
    "Each part is at most $MaxChunkBytes bytes.",
    "Rejoined SHA-256: $concatHash",
    'If the submission form accepts only one item, use its complete-log sharing-link option.'
) | Set-Content -LiteralPath (Join-Path $Destination 'UPLOAD-README.txt') -Encoding UTF8

Write-Host 'UPLOAD_LOG_PARTS_READY' -ForegroundColor Green
Write-Host "Directory: $Destination"
Write-Host "Parts:     $($parts.Count)"
Write-Host "SHA256:    $concatHash"
