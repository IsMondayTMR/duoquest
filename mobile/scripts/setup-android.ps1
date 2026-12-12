$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$mobileRoot = Split-Path -Parent $PSScriptRoot
$workspaceRoot = Split-Path -Parent $mobileRoot
$toolRoot = Join-Path $workspaceRoot '.tools'
$downloadRoot = Join-Path $workspaceRoot '.cache\android-downloads'
$sdkRoot = Join-Path $toolRoot 'android-sdk'
New-Item -ItemType Directory -Path $toolRoot, $downloadRoot, $sdkRoot -Force | Out-Null

function Get-VerifiedArchive([string]$Url, [string]$Path, [string]$Algorithm, [string]$Checksum) {
    if (Test-Path -LiteralPath $Path) {
        if ((Get-FileHash -LiteralPath $Path -Algorithm $Algorithm).Hash -eq $Checksum) { return }
    }
    Invoke-WebRequest -Uri $Url -OutFile $Path -TimeoutSec 300
    if ((Get-FileHash -LiteralPath $Path -Algorithm $Algorithm).Hash -ne $Checksum) {
        throw "Downloaded archive checksum mismatch: $([System.IO.Path]::GetFileName($Path))"
    }
}

$jdkRoot = Join-Path $toolRoot 'jdk'
$existingJdk = Get-ChildItem -LiteralPath $jdkRoot -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'bin\java.exe') } |
    Select-Object -First 1
if ($null -eq $existingJdk) {
    Write-Output 'Downloading verified Temurin JDK 17 into workspace...'
    $jdkZip = Join-Path $downloadRoot 'temurin17.zip'
    Get-VerifiedArchive 'https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jdk_x64_windows_hotspot_17.0.21.1_2.zip' $jdkZip 'SHA256' 'eafba0944f777abdc74d5aad16049c9b5a1275b6ce99e2939ba9f7f3e6f08c87'
    Expand-Archive -LiteralPath $jdkZip -DestinationPath $jdkRoot -Force
}

$sdkManager = Join-Path $sdkRoot 'cmdline-tools\latest\bin\sdkmanager.bat'
if (-not (Test-Path -LiteralPath $sdkManager)) {
    Write-Output 'Downloading verified Android command-line tools into workspace...'
    $toolsZip = Join-Path $downloadRoot 'android-command-tools.zip'
    Get-VerifiedArchive 'https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip' $toolsZip 'SHA1' '967ec3b35648fec8bb5720e2745b04073767a1ce'
    $stageRoot = Join-Path $downloadRoot 'command-tools-stage'
    Expand-Archive -LiteralPath $toolsZip -DestinationPath $stageRoot -Force
    $latestTools = Join-Path $sdkRoot 'cmdline-tools\latest'
    New-Item -ItemType Directory -Path $latestTools -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $stageRoot 'cmdline-tools') -Force | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $latestTools -Recurse -Force
    }
}

. (Join-Path $PSScriptRoot 'android-env.ps1')
Write-Output 'Installing Android platform tools, API 36, build tools, NDK and CMake...'
$installLog = Join-Path $downloadRoot 'sdk-install.log'
$androidCli = Join-Path $sdkRoot 'cmdline-tools\latest\bin\android.exe'
# Tools 24 uses the Android CLI package paths. The legacy sdkmanager shim can
# split semicolon package names while still returning success on Windows.
& $androidCli --no-metrics "--sdk=$sdkRoot" sdk install 'platform-tools' 'platforms/android-36' 'build-tools/36.0.0' 'build-tools/35.0.0' 'ndk/27.1.12297006' 'cmake/3.22.1' *> $installLog
if ($LASTEXITCODE -ne 0) { throw "SDK package installation failed; see $installLog" }
foreach ($relativePath in @('platform-tools\adb.exe', 'platforms\android-36\android.jar', 'build-tools\36.0.0\aapt2.exe', 'ndk\27.1.12297006\source.properties', 'cmake\3.22.1\bin\cmake.exe')) {
    if (-not (Test-Path -LiteralPath (Join-Path $sdkRoot $relativePath))) {
        throw "SDK component missing after installation: $relativePath; see $installLog"
    }
}
Write-Output 'Workspace Android build toolchain ready.'
