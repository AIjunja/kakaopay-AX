[CmdletBinding()]
param()

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$PrepId = '019f4c20-c415-7f20-bfe9-7e3f431c636f'
$SessionRoot = Join-Path $HOME '.codex\sessions'
$Source = @(Get-ChildItem -LiteralPath $SessionRoot -Recurse -File -Filter "*$PrepId*.jsonl" -ErrorAction SilentlyContinue | Select-Object -First 1)

if ($Source) {
    $Locked = $false
    try {
        $probe = [IO.File]::Open($Source[0].FullName, 'Open', 'Read', 'None')
        $probe.Dispose()
    } catch { $Locked = $true }
    [pscustomobject]@{
        Kind = 'preparation-source'
        Path = $Source[0].FullName
        Bytes = $Source[0].Length
        Status = $(if ($Locked) { 'ACTIVE_NOT_FINAL' } else { 'CLOSED_READY_TO_FINALIZE' })
    }
}

foreach ($kind in 'codex','raw-codex') {
    $dir = Join-Path $Root "logs\$kind"
    if (Test-Path -LiteralPath $dir) {
        Get-ChildItem -LiteralPath $dir -File -Filter '*.jsonl' | ForEach-Object {
            [pscustomobject]@{
                Kind = $kind
                Path = $_.FullName
                Bytes = $_.Length
                Status = 'FILE_PRESENT'
            }
        }
    }
}

