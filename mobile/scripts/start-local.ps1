param([switch]$Practice)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'android-env.ps1')
$mobileRoot = Split-Path -Parent $PSScriptRoot
$apkName = if ($Practice) { 'DuoQuest-emulator.apk' } else { 'DuoQuest-fantasy-test.apk' }
$activity = if ($Practice) { 'com.duoquest.mobile.emulator/com.duoquest.mobile.MainActivity' } else { 'com.duoquest.mobile/.MainActivity' }
$apkPath = Join-Path $mobileRoot "dist\$apkName"
if (-not (Test-Path -LiteralPath $apkPath)) {
    $option = if ($Practice) { ' -Practice' } else { '' }
    throw "$apkName is missing. Run scripts/build-android.ps1$option first."
}

& (Join-Path $PSScriptRoot 'start-emulator.ps1') -Visible -Gpu host
$adbPath = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
Write-Output 'Waiting for Android to finish booting...'
$bootDeadline = (Get-Date).AddSeconds(180)
$booted = $false
do {
    $probeErrorPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $bootState = & $adbPath -s emulator-5560 shell getprop sys.boot_completed 2>$null
        $bootExitCode = $LASTEXITCODE
    } finally { $ErrorActionPreference = $probeErrorPreference }
    if ($bootExitCode -eq 0 -and ($bootState -join '').Trim() -eq '1') { $booted = $true; break }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $bootDeadline)
if (-not $booted) { throw 'Android did not finish booting within 3 minutes. See .cache/android/emulator.stderr.log.' }

& $adbPath -s emulator-5560 install -r $apkPath
if ($LASTEXITCODE -ne 0) { throw 'Could not install the DuoQuest test APK.' }
$launchOutput = & $adbPath -s emulator-5560 shell am start -W -n $activity
if ($LASTEXITCODE -ne 0 -or ($launchOutput -match '^Error')) { throw ('Could not open DuoQuest: ' + ($launchOutput -join ' ')) }
$launchOutput | Write-Output
Write-Output 'DuoQuest is open in the Android emulator. No Metro server is required for this APK.'
