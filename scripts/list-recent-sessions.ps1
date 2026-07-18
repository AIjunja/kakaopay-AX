[CmdletBinding()]
param([ValidateRange(1, 30)][int]$Limit = 10)

$SessionRoot = Join-Path $HOME '.codex\sessions'
if (-not (Test-Path -LiteralPath $SessionRoot -PathType Container)) {
    throw "Codex session directory not found: $SessionRoot"
}

Get-ChildItem -LiteralPath $SessionRoot -Recurse -File -Filter '*.jsonl' |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First $Limit |
    ForEach-Object {
        $match = [regex]::Match($_.Name, '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}')
        $locked = $false
        try {
            $probe = [IO.File]::Open($_.FullName, 'Open', 'Read', 'None')
            $probe.Dispose()
        } catch { $locked = $true }
        [pscustomobject]@{
            SessionId = $(if ($match.Success) { $match.Value } else { 'UNKNOWN' })
            Status = $(if ($locked) { 'ACTIVE' } else { 'CLOSED' })
            LastWriteTime = $_.LastWriteTime
            Bytes = $_.Length
            Path = $_.FullName
        }
    } | Format-Table -AutoSize
