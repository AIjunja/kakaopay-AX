[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$TestRoot = Join-Path $env:TEMP ("kps-log-split-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $TestRoot | Out-Null
$SessionId = '11111111-2222-3333-4444-555555555555'
$Source = Join-Path $TestRoot 'fixture.jsonl'
$builder = [Text.StringBuilder]::new()
1..30 | ForEach-Object {
    [void]$builder.Append('{"type":"message","sequence":')
    [void]$builder.Append($_)
    [void]$builder.Append(',"text":"public test line"}')
    [void]$builder.Append("`n")
}
[IO.File]::WriteAllText($Source, $builder.ToString(), [Text.UTF8Encoding]::new($false))

& (Join-Path $PSScriptRoot 'split-upload-log.ps1') `
    -SourcePath $Source `
    -SessionId $SessionId `
    -MaxChunkBytes 250 `
    -OutputRoot (Join-Path $TestRoot 'upload') | Out-Null

$manifestPath = Get-ChildItem -LiteralPath (Join-Path $TestRoot 'upload') -Recurse -File -Filter 'UPLOAD-MANIFEST.json' | Select-Object -First 1
if (-not $manifestPath) { throw 'Split test manifest was not created.' }
$manifest = Get-Content -Raw -Encoding UTF8 $manifestPath.FullName | ConvertFrom-Json
if (-not $manifest.byte_for_byte_rejoin_verified) { throw 'Rejoin verification did not pass.' }
if ($manifest.part_count -lt 2) { throw 'Fixture did not exercise multi-part splitting.' }
if (@($manifest.parts | Where-Object bytes -gt 250).Count -gt 0) { throw 'Test chunk exceeded 250 bytes.' }

Write-Host 'LOG_SPLIT_TEST_OK' -ForegroundColor Green
