[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Prototype = Join-Path $Root 'prototype'
$Required = @(
    'index.html','styles.css','engine.js','behavior_engine.js','app.js','market_service.py','news_service.py','toss_market_service.py','server.py','evidence.json','demo-config.json',
    'test_news_service.py','test_toss_market_service.py','assets\brand\kakao-official-ci.png',
    'assets\fonts\KakaoSmallSans-Regular.woff2','assets\fonts\KakaoSmallSans-Bold.woff2','assets\fonts\KakaoBigSans-Regular.woff2','assets\fonts\KakaoBigSans-Bold.woff2',
    'fixtures\normal.json','fixtures\missing.json','fixtures\forbidden.json','fixtures\new-input.json',
    'tests\run-tests.js'
)

foreach ($name in $Required) {
    $path = Join-Path $Prototype $name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing demo file: $path" }
}

$IndexSource = Get-Content -Raw -Encoding UTF8 (Join-Path $Prototype 'index.html')
$AppSource = Get-Content -Raw -Encoding UTF8 (Join-Path $Prototype 'app.js')
foreach ($dilemma in 'entry','exit','all') {
    if ($IndexSource -notmatch "data-dilemma=`"$dilemma`"") { throw "Dilemma choice is missing: $dilemma" }
}
if ($AppSource -notmatch 'renderPortfolioStep') { throw 'Portfolio input step is missing.' }
if ($AppSource -notmatch 'renderTimingReport') { throw 'Timing report is missing.' }
if ($AppSource -notmatch 'renderActionPlan') { throw 'Action plan is missing.' }

$Config = Get-Content -Raw -Encoding UTF8 (Join-Path $Prototype 'demo-config.json') | ConvertFrom-Json
foreach ($field in 'productName','version','mode','oneLine','user','situation','input','output','boundary','humanDecision') {
    if ($null -eq $Config.$field -or $Config.$field -eq '') { throw "demo-config.json missing field: $field" }
}

$Node = Get-Command node -ErrorAction SilentlyContinue
if (-not $Node) { throw 'Node.js was not found.' }

& $Node.Source (Join-Path $Prototype 'tests\run-tests.js')
if ($LASTEXITCODE -ne 0) { throw 'Prototype tests failed.' }

$Python = Get-Command python -ErrorAction SilentlyContinue
if (-not $Python) { $Python = Get-Command py -ErrorAction SilentlyContinue }
if (-not $Python) { throw 'Python was not found.' }

& $Python.Source -m py_compile (Join-Path $Prototype 'market_service.py') (Join-Path $Prototype 'news_service.py') (Join-Path $Prototype 'toss_market_service.py') (Join-Path $Prototype 'server.py')
if ($LASTEXITCODE -ne 0) { throw 'Python syntax check failed.' }

Push-Location $Prototype
try {
    & $Python.Source -m unittest -q
    if ($LASTEXITCODE -ne 0) { throw 'Market service unit tests failed.' }
} finally {
    Pop-Location
}

Write-Host 'KPS_LIVE_COMPANION_DEMO_OK' -ForegroundColor Green
