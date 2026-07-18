[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$SessionId = '019f4c20-c415-7f20-bfe9-7e3f431c636f'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$SessionRoot = Join-Path $HOME '.codex\sessions'
$matches = @(Get-ChildItem -LiteralPath $SessionRoot -Recurse -File -Filter "*$SessionId*.jsonl")
if ($matches.Count -ne 1) { throw "Expected one source JSONL; found $($matches.Count)." }
$Source = $matches[0]

try {
    $probe = [IO.File]::Open($Source.FullName, 'Open', 'Read', 'None')
    $probe.Dispose()
} catch {
    throw 'The preparation session is still active. Exit Codex completely, then run this script from a separate PowerShell.'
}

Push-Location -LiteralPath $Root
try {
    $payload = @{ transcript_path=$Source.FullName; cwd='.'; session_id=$SessionId } | ConvertTo-Json -Compress
    $oldEncoding = $OutputEncoding
    try {
        $OutputEncoding = [Text.UTF8Encoding]::new($false)
        $payload | python '.\tools\save_log.py' --tool codex
    } finally { $OutputEncoding = $oldEncoding }

    $conversation = "logs\codex\$SessionId.jsonl"
    if (-not (Test-Path -LiteralPath $conversation -PathType Leaf)) { throw 'Official conversation JSONL was not created.' }

    $secretPatterns = @(
        'sk-[A-Za-z0-9_-]{20,}',
        'gh[pousr]_[A-Za-z0-9]{20,}',
        'github_pat_[A-Za-z0-9_]{20,}',
        '(?i)Bearer\s+[A-Za-z0-9._~+/-]{20,}',
        '(?i)(api[_-]?key|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*["'']?[A-Za-z0-9._~+/-]{16,}'
    )
    $hits = 0
    foreach ($line in [IO.File]::ReadLines((Resolve-Path $conversation).Path)) {
        foreach ($pattern in $secretPatterns) { if ($line -match $pattern) { $hits++ } }
    }
    if ($hits -gt 0) { throw "Secret-like content detected in the official conversation log ($hits matches). Do not submit or edit it." }

    $markdown = 'logs\preparation\kps-plugin-and-finals-preparation-FINAL.md'
    python '.\tools\render_conversation_markdown.py' `
        --input $conversation `
        --output $markdown `
        --status FINAL_AFTER_SESSION_CLOSE `
        --session-id $SessionId
    if ($LASTEXITCODE -ne 0) { throw "Markdown renderer exited with $LASTEXITCODE" }

    $manifest = [ordered]@{
        session_id = $SessionId
        source_session_path = $Source.FullName
        source_session_bytes = $Source.Length
        source_session_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $Source.FullName).Hash
        official_conversation_jsonl = (Resolve-Path $conversation).Path
        official_conversation_bytes = (Get-Item -LiteralPath $conversation).Length
        official_conversation_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $conversation).Hash
        markdown_path = (Resolve-Path $markdown).Path
        markdown_bytes = (Get-Item -LiteralPath $markdown).Length
        markdown_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $markdown).Hash
        secret_pattern_scan = 'PASS'
        session_closed_before_generation = $true
    }
    $manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath 'logs\preparation\FINAL-MANIFEST.json' -Encoding UTF8
} finally { Pop-Location }

Write-Host 'PREPARATION_MARKDOWN_FINAL_READY' -ForegroundColor Green
Write-Host (Join-Path $Root 'logs\preparation\kps-plugin-and-finals-preparation-FINAL.md')
