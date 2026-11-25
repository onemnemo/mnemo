<#
.SYNOPSIS
  Prepares a Mnemo release: changelog, version numbers, a signed commit and a signed tag.

.DESCRIPTION
  Moves everything under "## Unreleased" in CHANGELOG.md to a "## <version>" section, sets the
  version in Directory.Build.props and the web package files, commits the result with a signed
  commit, and makes a signed tag on it. Nothing leaves the machine: the push
  command is printed at the end for you to run.

  A beta or release candidate (0.9.0-beta.1, 0.9.0-rc.1) gets a section of its own. A finished
  release (0.9.0) also folds the sections of its own betas and release candidates into its
  section, so the stable notes list everything that changed since the last stable release.

.PARAMETER Version
  The version without a leading v: X.Y.Z, X.Y.Z-beta.N or X.Y.Z-rc.N.

.PARAMETER DryRun
  Print the new changelog section and the planned commands, and change nothing.

.EXAMPLE
  ./scripts/release.ps1 0.9.0-beta.1
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$Version,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if ($Version -notmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(beta|rc)\.([1-9]\d*))?$') {
  throw "'$Version' is not X.Y.Z, X.Y.Z-beta.N or X.Y.Z-rc.N."
}
$core = '{0}.{1}.{2}' -f $Matches[1], $Matches[2], $Matches[3]
$isPrerelease = $Version -ne $core
$tag = "v$Version"

$repoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Invoke-Git {
  $output = & git -C $repoRoot @args
  if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed." }
  $output
}

function Read-Text([string]$relative) {
  [System.IO.File]::ReadAllText((Join-Path $repoRoot $relative), $utf8)
}

function Write-Text([string]$relative, [string]$text) {
  [System.IO.File]::WriteAllText((Join-Path $repoRoot $relative), $text, $utf8)
}

# Replaces exactly one match, so a file that changed shape fails loudly instead of being
# half updated.
function Set-One([string]$text, [string]$pattern, [string]$replacement, [string]$what) {
  $regex = New-Object System.Text.RegularExpressions.Regex($pattern, 'Multiline')
  $count = $regex.Matches($text).Count
  if ($count -ne 1) { throw "Expected one $what, found $count." }
  $regex.Replace($text, $replacement, 1)
}

function Get-Trimmed([string[]]$lines) {
  $start = 0
  $end = $lines.Count - 1
  while ($start -le $end -and $lines[$start].Trim() -eq '') { $start++ }
  while ($end -ge $start -and $lines[$end].Trim() -eq '') { $end-- }
  if ($start -gt $end) { return ,@() }
  ,@($lines[$start..$end])
}

# Splits a changelog section into the lines before its first "### " heading and an ordered
# map of heading to the lines under it.
function Split-Section([string[]]$lines) {
  $intro = New-Object System.Collections.Generic.List[string]
  $groups = [ordered]@{}
  $current = $null
  foreach ($line in $lines) {
    if ($line -match '^### ') {
      $current = $line.Trim()
      if (-not $groups.Contains($current)) { $groups[$current] = New-Object System.Collections.Generic.List[string] }
    } elseif ($null -eq $current) {
      $intro.Add($line)
    } else {
      $groups[$current].Add($line)
    }
  }
  @{ Intro = (Get-Trimmed $intro.ToArray()); Groups = $groups }
}

function Merge-Sections($sections) {
  $order = @('### Added', '### Changed', '### Deprecated', '### Removed', '### Fixed', '### Security')
  $intro = @()
  $headings = New-Object System.Collections.Generic.List[string]
  foreach ($section in $sections) {
    if ($intro.Count -eq 0 -and $section.Intro.Count -gt 0) { $intro = $section.Intro }
    foreach ($heading in $section.Groups.Keys) {
      if (-not $headings.Contains($heading)) { $headings.Add($heading) }
    }
  }
  $sorted = @($order | Where-Object { $headings.Contains($_) }) + @($headings | Where-Object { $order -notcontains $_ })

  $out = New-Object System.Collections.Generic.List[string]
  if ($intro.Count -gt 0) { $out.AddRange([string[]]$intro); $out.Add('') }
  foreach ($heading in $sorted) {
    $out.Add($heading)
    $out.Add('')
    foreach ($section in $sections) {
      if ($section.Groups.Contains($heading)) {
        $body = Get-Trimmed $section.Groups[$heading].ToArray()
        if ($body.Count -gt 0) { $out.AddRange([string[]]$body) }
      }
    }
    $out.Add('')
  }
  Get-Trimmed $out.ToArray()
}

# Preconditions. Every one of these is cheaper to hear about now than after a half release.
$branch = (Invoke-Git rev-parse --abbrev-ref HEAD | Out-String).Trim()
$dirty = Invoke-Git status --porcelain
if ($dirty -and -not $DryRun) { throw 'The working tree has uncommitted changes. Commit or set them aside first.' }
if (Invoke-Git tag -l $tag) { throw "$tag already exists." }

# Probed by running it, because Windows puts a Store installer stub named python3 on PATH that
# exists but cannot run anything.
$python = @('py', 'python3', 'python') | Where-Object {
  if (-not (Get-Command $_ -ErrorAction SilentlyContinue)) { return $false }
  & $_ -c 'pass' *> $null
  $LASTEXITCODE -eq 0
} | Select-Object -First 1
if ($python) {
  $tags = Invoke-Git tag -l 'v*' | ForEach-Object { "0`trefs/tags/$_" }
  $guard = $tags | & $python (Join-Path $repoRoot 'scripts/release_version_guard.py') $tag
  if ($LASTEXITCODE -ne 0) { throw ($guard | Out-String).Trim() }
} else {
  Write-Warning 'Python is not on PATH, so the version order check only runs in the release workflow.'
}

# The changelog.
$changelog = Read-Text 'CHANGELOG.md'
$newline = if ($changelog.Contains("`r`n")) { "`r`n" } else { "`n" }
$lines = $changelog -split '\r?\n'

$unreleasedAt = [Array]::IndexOf($lines, '## Unreleased')
if ($unreleasedAt -lt 0) { throw 'CHANGELOG.md has no "## Unreleased" heading.' }
if ([Array]::IndexOf($lines, "## $Version") -ge 0) { throw "CHANGELOG.md already has a ""## $Version"" section." }

# Each "## " heading and the line where its section ends.
$sections = @()
for ($i = 0; $i -lt $lines.Count; $i++) {
  if ($lines[$i] -match '^## ') {
    $end = $i + 1
    while ($end -lt $lines.Count -and $lines[$end] -notmatch '^## ') { $end++ }
    $sections += @{ Heading = $lines[$i]; Start = $i; End = $end }
  }
}
$unreleased = $sections | Where-Object { $_.Start -eq $unreleasedAt }
$unreleasedBody = Get-Trimmed $(if ($unreleased.End -gt $unreleasedAt + 1) { $lines[($unreleasedAt + 1)..($unreleased.End - 1)] } else { @() })
if ($unreleasedBody.Count -eq 0) { throw 'There is nothing under "## Unreleased" to release.' }

$folded = @()
if ($isPrerelease) {
  $body = $unreleasedBody
} else {
  $escaped = [regex]::Escape($core)
  $folded = @($sections | Where-Object { $_.Heading -match "^## $escaped-(beta|rc)\.\d+$" })
  $parts = @(Split-Section $unreleasedBody)
  foreach ($section in $folded) {
    # An empty section has no body lines, and a reversed range would read its heading instead.
    if ($section.End -gt $section.Start + 1) {
      $parts += Split-Section $lines[($section.Start + 1)..($section.End - 1)]
    }
  }
  $body = Merge-Sections $parts
}

$drop = @{}
foreach ($section in @($unreleased) + $folded) {
  for ($i = $section.Start; $i -lt $section.End; $i++) { $drop[$i] = $true }
}
$result = New-Object System.Collections.Generic.List[string]
for ($i = 0; $i -lt $lines.Count; $i++) {
  if ($i -eq $unreleasedAt) {
    $result.Add('## Unreleased')
    $result.Add('')
    $result.Add("## $Version")
    $result.Add('')
    $result.AddRange([string[]]$body)
    $result.Add('')
  }
  if (-not $drop.ContainsKey($i)) { $result.Add($lines[$i]) }
}
$newChangelog = $result -join $newline

# The version numbers. A prerelease keeps its suffix in Version, and VersionPrefix stays numeric
# because AssemblyVersion and FileVersion are built from it.
$props = Read-Text 'Directory.Build.props'
$props = Set-One $props '<VersionPrefix>[^<]*</VersionPrefix>' "<VersionPrefix>$core</VersionPrefix>" 'VersionPrefix in Directory.Build.props'
$props = Set-One $props '<Version>[^<]*</Version>' "<Version>$Version</Version>" 'Version in Directory.Build.props'

$package = Read-Text 'mnemo-web/package.json'
$package = Set-One $package '^(  "version": ")[^"]*(")' "`${1}$Version`${2}" 'top level version in mnemo-web/package.json'

$lock = Read-Text 'mnemo-web/package-lock.json'
$lock = Set-One $lock '^(  "version": ")[^"]*(")' "`${1}$Version`${2}" 'top level version in mnemo-web/package-lock.json'
$lock = Set-One $lock '^(      "name": "mnemo-web",\r?\n      "version": ")[^"]*(")' "`${1}$Version`${2}" 'root package version in mnemo-web/package-lock.json'

$changed = @('CHANGELOG.md', 'Directory.Build.props', 'mnemo-web/package.json', 'mnemo-web/package-lock.json')
$subject = "chore(release): prepare $Version"

Write-Host "## $Version" -ForegroundColor Cyan
Write-Host ''
$body | ForEach-Object { Write-Host $_ }
Write-Host ''
if ($folded.Count -gt 0) {
  Write-Host "Folded in: $(($folded | ForEach-Object { $_.Heading.Substring(3) }) -join ', '). Read the summary paragraph before pushing." -ForegroundColor Yellow
}

if ($DryRun) {
  Write-Host "Dry run. Would update $($changed -join ', '), commit '$subject' and tag $tag." -ForegroundColor Yellow
  return
}

Write-Text 'CHANGELOG.md' $newChangelog
Write-Text 'Directory.Build.props' $props
Write-Text 'mnemo-web/package.json' $package
Write-Text 'mnemo-web/package-lock.json' $lock

Invoke-Git add -- @changed | Out-Null
Invoke-Git commit -q -S -m $subject | Out-Null
Invoke-Git tag -s $tag -m "Mnemo $Version" | Out-Null

Write-Host "Committed '$subject' and tagged $tag, both signed." -ForegroundColor Green
Write-Host 'Check them with: git show --show-signature HEAD; git tag -v ' -NoNewline
Write-Host $tag
Write-Host ''
if ($branch -eq 'main') {
  Write-Host 'Nothing is pushed. To publish, run:'
  Write-Host "  git push --atomic origin main $tag"
} else {
  Write-Host "Nothing is pushed. You are on $branch, so open a pull request for it first:"
  Write-Host "  git push origin $branch"
  Write-Host "Once main is fast-forwarded to this commit, publish the tag:"
  Write-Host "  git push origin $tag"
}
