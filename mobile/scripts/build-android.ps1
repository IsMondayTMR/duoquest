param(
    [ValidateSet('arm64-v8a', 'x86_64', 'arm64-v8a,x86_64')]
    [string]$Architectures = 'arm64-v8a,x86_64',
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]*\.apk$')]
    [string]$OutputName = 'DuoQuest-fantasy-test.apk'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'android-env.ps1')
$mobileRoot = Split-Path -Parent $PSScriptRoot
Push-Location $mobileRoot
try {
    node scripts/check-env.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Mapbox public token is not configured.' }
    $env:CI = '1'
    $env:NODE_ENV = 'production'
    # A release variant embeds JavaScript so the test APK works without Metro.
    # The Expo-generated debug key is for local testing, never Play Store release.
    & .\android\gradlew.bat -p android :app:assembleRelease "-PreactNativeArchitectures=$Architectures" --no-daemon --max-workers=2 --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'Android APK compilation failed.' }
    $outputRoot = Join-Path $mobileRoot 'dist'
    New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $mobileRoot 'android\app\build\outputs\apk\release\app-release.apk') -Destination (Join-Path $outputRoot $OutputName) -Force
    Write-Output "Created mobile/dist/$OutputName (local test signing)."
} finally {
    Pop-Location
}
