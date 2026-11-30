# Runs many sync devices at once on the stand-in Drive and reports how long an edit takes to reach the others.
# Usage: powershell -File scripts/sync-fleet-bench.ps1 [-Devices 10] [-Edits 40] [-LatencyMs 400] [-PollMs 5000] [-HoldMs 3000] [-Out fleet.txt]
# (pwsh works the same way.)
param(
    [int]$Devices = 10,
    [int]$Edits = 40,
    [int]$EditGapMs = 700,
    [int]$LatencyMs = 400,
    [int]$PollMs = 5000,
    [int]$HoldMs = 3000,
    [string]$Out = (Join-Path ([IO.Path]::GetTempPath()) "sync-fleet-results.txt")
)

$ErrorActionPreference = "Stop"
$names = @("MNEMO_DATA_DIR", "SYNC_BENCH", "SYNC_BENCH_DEVICES", "SYNC_BENCH_EDITS", "SYNC_BENCH_EDIT_GAP_MS", "SYNC_BENCH_LATENCY_MS", "SYNC_BENCH_POLL_MS", "SYNC_BENCH_HOLD_MS", "SYNC_BENCH_OUT")
$saved = @{}
foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, "Process") }

$data = Join-Path ([IO.Path]::GetTempPath()) ("mnemo-bench-" + [guid]::NewGuid().ToString("N"))
$project = Join-Path (Join-Path $PSScriptRoot "..") "Mnemo.Sync.Tests"
$failed = $false
try {
    New-Item -ItemType Directory -Force $data | Out-Null
    $env:MNEMO_DATA_DIR = $data
    $env:SYNC_BENCH = "1"
    $env:SYNC_BENCH_DEVICES = "$Devices"
    $env:SYNC_BENCH_EDITS = "$Edits"
    $env:SYNC_BENCH_EDIT_GAP_MS = "$EditGapMs"
    $env:SYNC_BENCH_LATENCY_MS = "$LatencyMs"
    $env:SYNC_BENCH_POLL_MS = "$PollMs"
    $env:SYNC_BENCH_HOLD_MS = "$HoldMs"
    $env:SYNC_BENCH_OUT = $Out
    if (Test-Path $Out) { Remove-Item $Out }
    "machine: $env:COMPUTERNAME, $([Environment]::ProcessorCount) logical cores, $(Get-Date -Format s)" | Out-File $Out -Encoding utf8

    dotnet test $project -c Release --filter "FullyQualifiedName~SyncFleetBenchTests" --logger "console;verbosity=minimal"
    $failed = $LASTEXITCODE -ne 0
}
finally {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $saved[$name], "Process") }
    Remove-Item -Recurse -Force $data -ErrorAction SilentlyContinue
}

Get-Content $Out
if ($failed) {
    [Console]::Error.WriteLine("The fleet did not converge or every edit did not arrive. The numbers above show what was measured.")
    exit 1
}
