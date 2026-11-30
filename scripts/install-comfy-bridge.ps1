param([Parameter(Mandatory = $true)][string]$ComfyRoot)
$ErrorActionPreference = 'Stop'
$resolvedRoot = (Resolve-Path -LiteralPath $ComfyRoot).Path
if (-not (Test-Path -LiteralPath (Join-Path $resolvedRoot 'main.py'))) { throw 'Select the ComfyUI directory containing main.py.' }
$source = Join-Path $PSScriptRoot '..\integrations\comfyui\jellyfish_bridge'
$destination = Join-Path $resolvedRoot 'custom_nodes\jellyfish_bridge'
New-Item -ItemType Directory -Path $destination -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $source '__init__.py') -Destination $destination -Force
Copy-Item -LiteralPath (Join-Path $source 'web') -Destination $destination -Recurse -Force
Write-Output "Installed Jellyfish bridge at $destination. Start or restart ComfyUI."
