[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$SessionId = '019f4c20-c415-7f20-bfe9-7e3f431c636f'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$SessionRoot = Join-Path $HOME '.codex\sessions'
$matches = @(Get-ChildItem -LiteralPath $SessionRoot -Recurse -File -Filter "*$SessionId*.jsonl")
if ($matches.Count -ne 1) { throw "Expected one source JSONL; found $($matches.Count)." }
$Source = $matches[0]

$snapshotRelative = "logs\snapshots\$SessionId-IN_PROGRESS.raw.jsonl"
$snapshot = Join-Path $Root $snapshotRelative
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $snapshot) | Out-Null
$input = [IO.File]::Open($Source.FullName, 'Open', 'Read', 'ReadWrite')
$output = [IO.File]::Open($snapshot, 'Create', 'Write', 'None')
try { $input.CopyTo($output); $output.Flush() } finally { $output.Dispose(); $input.Dispose() }

Push-Location -LiteralPath $Root
try {
    $payload = @{ transcript_path=$snapshotRelative; cwd='.'; session_id="$SessionId-IN_PROGRESS" } | ConvertTo-Json -Compress
    $oldEncoding = $OutputEncoding
    try {
        $OutputEncoding = [Text.UTF8Encoding]::new($false)
        $payload | python '.\tools\save_log.py' --tool codex
    } finally { $OutputEncoding = $oldEncoding }

    $conversation = "logs\codex\$SessionId-IN_PROGRESS.jsonl"
    $markdown = 'logs\preparation\kps-plugin-and-finals-preparation-IN_PROGRESS.md'
    python '.\tools\render_conversation_markdown.py' `
        --input $conversation `
        --output $markdown `
        --status IN_PROGRESS_SNAPSHOT `
        --session-id $SessionId
    if ($LASTEXITCODE -ne 0) { throw "Markdown renderer exited with $LASTEXITCODE" }
} finally { Pop-Location }

Write-Host 'PREPARATION_MARKDOWN_SNAPSHOT_READY' -ForegroundColor Yellow
Write-Host (Join-Path $Root 'logs\preparation\kps-plugin-and-finals-preparation-IN_PROGRESS.md')
