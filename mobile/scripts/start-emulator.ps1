param(
    [switch]$Wait,
    [switch]$Visible,
    [ValidateSet('host', 'auto', 'swiftshader', 'swangle')]
    [string]$Gpu = 'host'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'android-env.ps1')
$workspaceRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
# Windows PowerShell 5.1 treats redirected native stderr as a terminating
# error under Stop. A missing emulator is expected during this probe.
$probeErrorPreference = $ErrorActionPreference
try {
    $ErrorActionPreference = 'Continue'
    $existingState = & "$env:ANDROID_HOME\platform-tools\adb.exe" -s emulator-5560 get-state 2>$null
    $existingExitCode = $LASTEXITCODE
} finally { $ErrorActionPreference = $probeErrorPreference }
if ($existingExitCode -eq 0 -and $existingState -eq 'device') {
    $existingAvd = & "$env:ANDROID_HOME\platform-tools\adb.exe" -s emulator-5560 emu avd name
    if ($existingAvd -notcontains 'DuoQuest_Mapbox') { throw 'Port 5560 belongs to another emulator. Leave it running and choose a different port for that device.' }
    Write-Output 'Workspace emulator already running (adb target emulator-5560).'
    if ($Visible) { Write-Output 'If no emulator window is visible, close the headless task emulator with adb -s emulator-5560 emu kill, then run this script again.' }
    return
}
$avdName = 'DuoQuest_Mapbox'
$avdDirectory = Join-Path $env:ANDROID_AVD_HOME "$avdName.avd"
New-Item -ItemType Directory -Path $env:ANDROID_AVD_HOME -Force | Out-Null
if (-not (Test-Path -LiteralPath (Join-Path $avdDirectory 'config.ini'))) {
    'no' | & "$env:ANDROID_HOME\cmdline-tools\latest\bin\avdmanager.bat" create avd --name $avdName --package 'system-images;android-36;google_apis;x86_64' --device 'pixel_7' --path $avdDirectory
    if ($LASTEXITCODE -ne 0) { throw 'Could not create workspace emulator.' }
}
$emulatorPath = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'
$logRoot = Join-Path $workspaceRoot '.cache\android'
$emulatorArguments = @('-avd', $avdName, '-port', '5560', '-no-audio', '-no-snapshot-save', '-no-boot-anim', '-memory', '2048', '-cores', '2', '-gpu', $Gpu)
$emulatorWindowStyle = 'Hidden'
if ($Visible) { $emulatorWindowStyle = 'Normal' } else { $emulatorArguments += '-no-window' }
$emulatorProcess = Start-Process -FilePath $emulatorPath -ArgumentList $emulatorArguments -WindowStyle $emulatorWindowStyle -PassThru -RedirectStandardOutput (Join-Path $logRoot 'emulator.stdout.log') -RedirectStandardError (Join-Path $logRoot 'emulator.stderr.log')
Write-Output "Workspace emulator starting (process $($emulatorProcess.Id), adb target emulator-5560)."
if ($Wait) {
    $emulatorProcess.WaitForExit()
    if ($emulatorProcess.ExitCode -ne 0) { throw "Emulator exited with code $($emulatorProcess.ExitCode)." }
}
