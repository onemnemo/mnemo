# Measures what a sync scan costs on a large generated library and writes the numbers to a file.
# Usage: powershell -File scripts/sync-bench.ps1 [-Notes 10000] [-Cards 10000] [-ReviewsPerCard 20] [-Out bench.txt]
# (pwsh works the same way.)
param(
    [int]$Notes = 10000,
    [int]$Cards = 10000,
    [int]$ReviewsPerCard = 20,
    [string]$Out = (Join-Path ([IO.Path]::GetTempPath()) "sync-bench-results.txt")
)

$ErrorActionPreference = "Stop"
$names = @("MNEMO_DATA_DIR", "SYNC_BENCH", "SYNC_BENCH_NOTES", "SYNC_BENCH_CARDS", "SYNC_BENCH_REVIEWS_PER_CARD", "SYNC_BENCH_OUT")
$saved = @{}
foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, "Process") }

$data = Join-Path ([IO.Path]::GetTempPath()) ("mnemo-bench-" + [guid]::NewGuid().ToString("N"))
$project = Join-Path (Join-Path $PSScriptRoot "..") "Mnemo.Infrastructure.Tests"
$failed = $false
try {
    New-Item -ItemType Directory -Force $data | Out-Null
    $env:MNEMO_DATA_DIR = $data
    $env:SYNC_BENCH = "1"
    $env:SYNC_BENCH_NOTES = "$Notes"
    $env:SYNC_BENCH_CARDS = "$Cards"
    $env:SYNC_BENCH_REVIEWS_PER_CARD = "$ReviewsPerCard"
    $env:SYNC_BENCH_OUT = $Out
    if (Test-Path $Out) { Remove-Item $Out }
    "machine: $env:COMPUTERNAME, $([Environment]::ProcessorCount) logical cores, $(Get-Date -Format s)" | Out-File $Out -Encoding utf8

    dotnet test $project -c Release --filter "FullyQualifiedName~SyncScanBenchTests" --logger "console;verbosity=minimal"
    $failed = $LASTEXITCODE -ne 0
}
finally {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $saved[$name], "Process") }
    Remove-Item -Recurse -Force $data -ErrorAction SilentlyContinue
}

if ($failed) {
    [Console]::Error.WriteLine("The benchmark failed, so its numbers are not shown.")
    exit 1
}
Get-Content $Out
