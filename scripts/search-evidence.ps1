[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$Query,
    [ValidateRange(1, 50)]
    [int]$Limit = 12,
    [ValidateSet(1, 2, 3)]
    [int]$Tier,
    [string]$Tag,
    [switch]$Json
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Python = Get-Command python -ErrorAction SilentlyContinue
if (-not $Python) { $Python = Get-Command py -ErrorAction SilentlyContinue }
if (-not $Python) { throw 'Python was not found.' }

$Arguments = @((Join-Path $Root 'tools\search_evidence.py'), $Query, '--limit', $Limit)
if ($PSBoundParameters.ContainsKey('Tier')) { $Arguments += @('--tier', $Tier) }
if ($Tag) { $Arguments += @('--tag', $Tag) }
if ($Json) { $Arguments += '--json' }

& $Python.Source @Arguments
if ($LASTEXITCODE -ne 0) { throw "Evidence search exited with $LASTEXITCODE" }
