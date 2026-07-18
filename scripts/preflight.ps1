[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$checks = [System.Collections.Generic.List[object]]::new()

function Add-Check([string]$Name, [bool]$Passed, [string]$Detail) {
    $checks.Add([pscustomobject]@{ Check = $Name; Passed = $Passed; Detail = $Detail })
}

$required = @(
    '.codex\hooks.json',
    '.claude\settings.json',
    'tools\save_log.py',
    'tools\build_evidence_corpus.py',
    'tools\search_evidence.py',
    'tools\test_evidence_corpus.py',
    'tools\render_conversation_markdown.py',
    'competition-meta-prompt.txt',
    'FIELD-START-META-PROMPT.txt',
    'intake\REQUIREMENTS-TRANSCRIPT.txt',
    'briefs\01-requirement-extraction.md',
    'briefs\00-evidence-shortlist.md',
    'briefs\02-product-brief.md',
    'briefs\03-demo-and-submission.md',
    'prototype\index.html',
    'prototype\styles.css',
    'prototype\app.js',
    'prototype\demo-config.json',
    'VIDEO-BRIEF.md',
    'Q&A-CARD.md',
    'TOMORROW-CHECKLIST.md',
    'evidence\README.md',
    'evidence\PAIN-POINT-MAP.md',
    'evidence\corpus\evidence.jsonl',
    'evidence\corpus\index.json',
    'scripts\search-evidence.ps1',
    'FINAL-NOTICE-MERGED.md',
    'scripts\prepare-upload-logs.ps1',
    'scripts\split-upload-log.ps1',
    'scripts\test-log-splitting.ps1',
    'scripts\list-recent-sessions.ps1',
    'scripts\snapshot-prep-markdown.ps1',
    'scripts\finalize-prep-markdown.ps1'
)

foreach ($rel in $required) {
    $full = Join-Path $Root $rel
    Add-Check "file:$rel" (Test-Path -LiteralPath $full -PathType Leaf) $full
}

try {
    Get-Content -Raw -Encoding UTF8 (Join-Path $Root '.codex\hooks.json') | ConvertFrom-Json | Out-Null
    Add-Check 'codex-hooks-json' $true 'valid JSON'
} catch { Add-Check 'codex-hooks-json' $false $_.Exception.Message }

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) { $python = Get-Command py -ErrorAction SilentlyContinue }
Add-Check 'python' ($null -ne $python) ($(if ($python) { $python.Source } else { 'not found' }))
if ($python) {
    & $python.Source -m py_compile (Join-Path $Root 'tools\save_log.py')
    Add-Check 'save-log-syntax' ($LASTEXITCODE -eq 0) 'python -m py_compile'
    & $python.Source (Join-Path $Root 'tools\test_evidence_corpus.py') *> $null
    Add-Check 'evidence-corpus-tests' ($LASTEXITCODE -eq 0) '8 evidence corpus tests'
}

$codex = Get-Command codex -ErrorAction SilentlyContinue
Add-Check 'codex-cli' ($null -ne $codex) ($(if ($codex) { $codex.Source } else { 'not found' }))
if ($codex) {
    $version = (& $codex.Source --version 2>&1 | Out-String).Trim()
    Add-Check 'codex-version' ($LASTEXITCODE -eq 0) $version
}

$logs = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
Add-Check 'logs-writable' (Test-Path -LiteralPath $logs -PathType Container) $logs

try {
    & (Join-Path $Root 'scripts\check-demo.ps1') | Out-Null
    Add-Check 'neutral-demo-shell' $true 'config and required files valid'
} catch { Add-Check 'neutral-demo-shell' $false $_.Exception.Message }

try {
    & (Join-Path $Root 'scripts\test-log-splitting.ps1') | Out-Null
    Add-Check 'log-split-byte-integrity' $true 'multi-part split and rejoin SHA-256 valid'
} catch { Add-Check 'log-split-byte-integrity' $false $_.Exception.Message }

$checks | Format-Table -AutoSize
if ($checks.Where({ -not $_.Passed }).Count -gt 0) {
    throw 'Preflight failed. Fix the failed rows before starting the competition session.'
}

Write-Host "`nKPS_FINALS_PREFLIGHT_OK" -ForegroundColor Green
