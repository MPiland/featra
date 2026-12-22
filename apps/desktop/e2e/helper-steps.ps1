# Dot-sourced by the e2e harness's PowerShell helpers (user32-helper.ps1, busy-user.ps1). Write-Step writes one line to
# stderr, "<ms since this PowerShell started> ms: <step>", so a helper that doesn't answer in time says how far it got
# and how long each step took (BUG-11, BUG-27): helper-process.ts keeps the lines and puts them in its failure.
# Test-only.
$FeatraStarted = [System.Diagnostics.Process]::GetCurrentProcess().StartTime
function Write-Step([string]$What) {
  $ms = [int]((Get-Date) - $FeatraStarted).TotalMilliseconds
  [Console]::Error.WriteLine("$ms ms: $What"); [Console]::Error.Flush()
}
Write-Step "PowerShell is running $(Split-Path -Leaf $MyInvocation.PSCommandPath)"
