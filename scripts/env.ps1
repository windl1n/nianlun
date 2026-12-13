# Dot-source from PowerShell to activate project-local tools for this session only.
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LocalTools = Join-Path $ProjectRoot '.tools'
$NodeModules = Join-Path $LocalTools 'node24\node_modules'
if (Test-Path "$NodeModules\node-win-x64\bin\node.exe") {
    $env:Path = "$LocalTools\node24;$NodeModules\node-win-x64\bin;$env:Path"
}
# Pick up the optional Playwright cache in a new shell. Respect explicit overrides.
if (-not $env:PLAYWRIGHT_BROWSERS_PATH -and (Test-Path -LiteralPath "$LocalTools\browsers\.links" -PathType Container)) {
    $env:PLAYWRIGHT_BROWSERS_PATH = "$LocalTools\browsers"
}
if (Test-Path "$LocalTools\sdk\cmdline-tools\latest") {
    $env:ANDROID_HOME = "$LocalTools\sdk"
    $env:Path = "$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:Path"
}
$env:GRADLE_USER_HOME = "$LocalTools\gradle"
$env:ANDROID_USER_HOME = "$LocalTools\.android"
$env:ANDROID_SDK_HOME = "$LocalTools"
$env:CAP_TELEMETRY_DISABLED = '1'
if (Test-Path "$LocalTools\jdk21\bin\jlink.exe") { $env:JAVA_HOME = "$LocalTools\jdk21" }
if ($env:JAVA_HOME) { $env:Path = "$env:JAVA_HOME\bin;$env:Path" }
