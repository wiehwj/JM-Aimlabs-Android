<#
  One-click Android APK builder with a self-contained toolchain.

  ============================ IMPORTANT ============================
  THIS FILE MUST STAY PURE ASCII. No Chinese, no full-width punctuation.

  Why: build_apk.bat invokes Windows PowerShell 5.1, which reads a BOM-less
  .ps1 as ANSI/GBK. A UTF-8 full-width character such as U+FF09 can then
  consume the following newline byte, merging two lines together and
  producing bogus parse errors like "Unexpected token ')'".
  ===================================================================

  Steps (each one is skipped when already present):
    1. Download Temurin JDK 17         -> android/.toolchain/jdk17
    2. Download Android cmdline-tools  -> android/.toolchain/android-sdk
    3. sdkmanager: platform-tools, platforms;android-34, build-tools;34.0.0
    4. Download Gradle 8.7             -> android/.toolchain/gradle-8.7
    5. Download Python 3.11 runtime    -> android/.toolchain/python311
    6. Write local.properties (sdk.dir)
    7. gradle assembleRelease

  Output: android/app/build/outputs/apk/release/app-release.apk

  Usage:
    powershell -ExecutionPolicy Bypass -File build_apk.ps1
    powershell -ExecutionPolicy Bypass -File build_apk.ps1 -Abi arm64
    powershell -ExecutionPolicy Bypass -File build_apk.ps1 -Clean
#>
param(
    [ValidateSet('arm64', 'x86_64')]
    [string]$Abi = 'arm64',
    [switch]$Clean
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # PS5.1 progress bar makes big downloads far slower
# Windows PowerShell 5.1 defaults to old TLS on some machines; GitHub/Google need 1.2.
try {
    [Net.ServicePointManager]::SecurityProtocol =
        [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch { }

$Root      = $PSScriptRoot
$Tool      = Join-Path $Root '.toolchain'
$JdkDir    = Join-Path $Tool 'jdk17'
$SdkDir    = Join-Path $Tool 'android-sdk'
$GradleDir = Join-Path $Tool 'gradle-8.7'
$PythonDir = Join-Path $Tool 'python311'
$PythonExe = Join-Path $PythonDir 'python.exe'
$CacheDir  = Join-Path $Tool 'cache'

$JdkUrl = 'https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jdk_x64_windows_hotspot_17.0.21.1_2.zip'
$JdkSha256 = 'eafba0944f777abdc74d5aad16049c9b5a1275b6ce99e2939ba9f7f3e6f08c87'

# Prefer an explicitly configured mirror only when it serves the same
# publisher artifact; the pinned SHA-256 below is always authoritative.
$GradleUrls = @(
    'https://services.gradle.org/distributions/gradle-8.7-bin.zip'
)
$GradleSha256 = '544c35d6bd849ae8a5ed0bcea39ba677dc40f49df7d1835561582da2009b961d'

# Google rotates the cmdline-tools filename. If this 404s, copy the current
# link from https://developer.android.com/studio#command-line-tools-only
$CmdlineUrl = 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip'
$CmdlineSha256 = '4d6931209eebb1bfb7c7e8b240a6a3cb3ab24479ea294f3539429574b1eec862'

# NuGet's official "python" package is a self-contained Windows Python runtime.
# It avoids depending on whichever python.exe happens to be first on PATH.
$PythonUrl = 'https://www.nuget.org/api/v2/package/python/3.11.9'
$PythonSha256 = '9283876d58c017e0e846f95b490da3bca0fc0a6ee1134b2870677cfb7eec3c67'

# Local wheels are checked before they enter Chaquopy's environment.
$CurlCffiWheel = Join-Path $Root 'chaquopy-wheels\curl_cffi-0.16.3-py3-none-any.whl'
$CurlCffiSha256 = 'bcc78dcbfc38859b59a641b3d7e6247ab5f3031a6997e3746f8a243bfb71fc76'
$Img2PdfWheel = Join-Path $Root 'chaquopy-wheels\img2pdf-0.6.3-py3-none-any.whl'
$Img2PdfSha256 = '89a68613a2db3db4c3f3682f788e28c190e2224a44768f20702be9f94d16d9e7'

function Info($m)  { Write-Host "[*]  $m" -ForegroundColor Cyan }
function Ok($m)    { Write-Host "[OK] $m" -ForegroundColor Green }
function Warn2($m) { Write-Host "[!]  $m" -ForegroundColor Yellow }
function Fail($m)  { Write-Host "[X]  $m" -ForegroundColor Red }

function EnsureDir($p) {
    if (-not (Test-Path $p)) { New-Item -ItemType Directory -Force -Path $p | Out-Null }
}

function Get-VerifiedSha256($path, $expected, $label) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        Fail "missing $label"
        throw "missing verified artifact: $label"
    }
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
    if ($actual -ne $expected.ToLowerInvariant()) {
        Fail "$label SHA-256 mismatch"
        throw "checksum mismatch for $label"
    }
    Ok "SHA-256 verified: $label"
}

# Download with a list of fallback URLs. A stalled mirror is skipped.
function Get-FileMirrors($urls, $out, $sha256, $label) {
    if (Test-Path $out) {
        $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $out).Hash.ToLowerInvariant()
        if ($actual -eq $sha256.ToLowerInvariant()) {
            Ok "already downloaded and verified: $label"
            return
        }
        Warn2 "cached $label failed SHA-256 verification; downloading again"
        Remove-Item -LiteralPath $out -Force
    }
    EnsureDir (Split-Path $out -Parent)
    $tmp = "$out.part"
    foreach ($u in $urls) {
        try {
            Info "downloading $u"
            if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
            Invoke-WebRequest -Uri $u -OutFile $tmp -TimeoutSec 900 -UseBasicParsing
            $len = (Get-Item $tmp).Length
            if ($len -lt 1MB) {
                Warn2 "file only $([math]::Round($len / 1MB, 2)) MB - looks wrong, next mirror"
                continue
            }
            $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash.ToLowerInvariant()
            if ($actual -ne $sha256.ToLowerInvariant()) {
                Warn2 "SHA-256 mismatch from mirror, next mirror"
                continue
            }
            Move-Item -Force $tmp $out
            Ok ("saved and verified: {0} ({1:N1} MB)" -f $label, ($len / 1MB))
            return
        } catch {
            Warn2 "mirror failed: $($_.Exception.Message)"
        }
    }
    if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
    Fail "all mirrors failed for $label"
    throw "verified download failed"
}

function Expand-Zip($zip, $dest) {
    EnsureDir $dest
    Info "extracting $(Split-Path $zip -Leaf) ..."
    Expand-Archive -Path $zip -DestinationPath $dest -Force
}

function Has-Java($dir) { Test-Path (Join-Path $dir 'bin\java.exe') }

# =====================================================================
Write-Host ''
Write-Host '============================================================' -ForegroundColor Magenta
Write-Host '  JMComic GUI  -  Android APK builder' -ForegroundColor Magenta
Write-Host '============================================================' -ForegroundColor Magenta
Write-Host "  ABI    : $Abi"
Write-Host "  Tooling: $Tool"
Write-Host ''

EnsureDir $Tool
EnsureDir $CacheDir

# ---------------------------------------------------------------------
# 1) JDK 17
# ---------------------------------------------------------------------
Write-Host '[1/7] preparing JDK 17 ...' -ForegroundColor White

if (Has-Java $JdkDir) {
    Ok 'JDK ready'
} elseif ($env:JAVA_HOME -and (Has-Java $env:JAVA_HOME)) {
    Ok "reusing system JAVA_HOME: $env:JAVA_HOME"
    $JdkDir = $env:JAVA_HOME
} else {
    $jdkZip = Join-Path $CacheDir 'jdk17.zip'
    Get-FileMirrors @($JdkUrl) $jdkZip $JdkSha256 'Temurin JDK 17.0.21.1+2'
    $tmpJdk = Join-Path $Tool '_jdk_tmp'
    if (Test-Path $tmpJdk) { Remove-Item $tmpJdk -Recurse -Force }
    Expand-Zip $jdkZip $tmpJdk
    $inner = Get-ChildItem $tmpJdk -Directory | Select-Object -First 1
    if ($inner) { Move-Item $inner.FullName $JdkDir } else { Move-Item $tmpJdk $JdkDir }
    if (Test-Path $tmpJdk) { Remove-Item $tmpJdk -Recurse -Force -ErrorAction SilentlyContinue }
    if (-not (Has-Java $JdkDir)) {
        Fail "JDK extracted but bin\java.exe not found under $JdkDir"
        exit 1
    }
    Ok 'JDK ready'
}

$env:JAVA_HOME = $JdkDir
$env:PATH = (Join-Path $JdkDir 'bin') + ';' + $env:PATH
$javaExe = Join-Path $JdkDir 'bin\java.exe'
# java -version writes to STDERR. With ErrorActionPreference=Stop a native
# stderr line becomes a terminating error, so the merge happens inside cmd.
$javaVer = (& cmd /c "`"$javaExe`" -version 2>&1" | Select-Object -First 1)
Info ("java: " + $javaVer)

# ---------------------------------------------------------------------
# 2) Android cmdline-tools
# ---------------------------------------------------------------------
Write-Host ''
Write-Host '[2/7] preparing Android cmdline-tools ...' -ForegroundColor White

$sdkManager = Join-Path $SdkDir 'cmdline-tools\latest\bin\sdkmanager.bat'
if (Test-Path $sdkManager) {
    Ok 'cmdline-tools ready'
} else {
    $clZip = Join-Path $CacheDir 'cmdline-tools.zip'
    Get-FileMirrors @($CmdlineUrl) $clZip $CmdlineSha256 'Android cmdline-tools 11076708'
    $tmpCl = Join-Path $Tool '_cmdline_tmp'
    if (Test-Path $tmpCl) { Remove-Item $tmpCl -Recurse -Force }
    Expand-Zip $clZip $tmpCl
    # sdkmanager insists on the path cmdline-tools/latest
    $latest = Join-Path $SdkDir 'cmdline-tools\latest'
    EnsureDir (Split-Path $latest -Parent)
    if (Test-Path $latest) { Remove-Item $latest -Recurse -Force }
    $src = Join-Path $tmpCl 'cmdline-tools'
    if (-not (Test-Path $src)) { $src = $tmpCl }
    Move-Item $src $latest
    Remove-Item $tmpCl -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path $sdkManager)) {
        Fail "unexpected cmdline-tools layout, missing: $sdkManager"
        exit 1
    }
    Ok 'cmdline-tools ready'
}

# ---------------------------------------------------------------------
# 3) SDK packages + licenses
# ---------------------------------------------------------------------
Write-Host ''
Write-Host '[3/7] installing SDK packages ...' -ForegroundColor White
$env:ANDROID_HOME = $SdkDir
$env:ANDROID_SDK_ROOT = $SdkDir

$yesFile = Join-Path $CacheDir 'yes.txt'
if (-not (Test-Path $yesFile)) { ('y' + "`n") * 60 | Set-Content -Encoding ASCII $yesFile }

Info 'accepting SDK licenses ...'
Get-Content $yesFile | & cmd /c "`"$sdkManager`" --sdk_root=`"$SdkDir`" --licenses 2>&1" |
    Select-Object -Last 3 | ForEach-Object { Write-Host "    $_" }

Info 'installing platform-tools / platforms;android-34 / build-tools;34.0.0 ...'
Get-Content $yesFile | & cmd /c "`"$sdkManager`" --sdk_root=`"$SdkDir`" platform-tools `"platforms;android-34`" `"build-tools;34.0.0`" 2>&1" |
    Select-Object -Last 5 | ForEach-Object { Write-Host "    $_" }

if (-not (Test-Path (Join-Path $SdkDir 'platforms\android-34'))) {
    Fail 'SDK package install failed: platforms/android-34 is missing'
    exit 1
}
Ok 'SDK packages ready'

# ---------------------------------------------------------------------
# 4) Gradle
# ---------------------------------------------------------------------
Write-Host ''
Write-Host '[4/7] preparing Gradle 8.7 ...' -ForegroundColor White
$gradleExe = Join-Path $GradleDir 'bin\gradle.bat'
if (Test-Path $gradleExe) {
    Ok 'Gradle ready'
} else {
    $gz = Join-Path $CacheDir 'gradle-8.7-bin.zip'
    Get-FileMirrors $GradleUrls $gz $GradleSha256 'Gradle 8.7'
    Expand-Zip $gz $Tool
    if (-not (Test-Path $gradleExe)) {
        Fail "Gradle extracted but not found at $gradleExe"
        exit 1
    }
    Ok 'Gradle ready'
}

# ---------------------------------------------------------------------
# 5) local.properties + ABI
# ---------------------------------------------------------------------
Write-Host ''
# ---------------------------------------------------------------------
# 5) Windows Python 3.11 for Chaquopy
# ---------------------------------------------------------------------
Write-Host ''
Write-Host '[5/7] preparing Python 3.11 for Chaquopy ...' -ForegroundColor White
if (Test-Path $PythonExe) {
    Ok 'Python 3.11 ready'
} else {
    $pyZip = Join-Path $CacheDir 'python-3.11.9.zip'
    Get-FileMirrors @($PythonUrl) $pyZip $PythonSha256 'Python 3.11.9 runtime'
    $tmpPy = Join-Path $Tool '_python311_tmp'
    if (Test-Path $tmpPy) { Remove-Item $tmpPy -Recurse -Force }
    Expand-Zip $pyZip $tmpPy
    $srcPython = Join-Path $tmpPy 'tools'
    if (-not (Test-Path (Join-Path $srcPython 'python.exe'))) {
        Fail "unexpected Python package layout under $tmpPy"
        exit 1
    }
    Move-Item $srcPython $PythonDir
    Remove-Item $tmpPy -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path $PythonExe)) {
        Fail "Python 3.11 extracted but python.exe not found at $PythonExe"
        exit 1
    }
    Ok 'Python 3.11 ready'
}
$pyVer = (& cmd /c "`"$PythonExe`" --version 2>&1" | Select-Object -First 1)
Info ("python: " + $pyVer)

# ---------------------------------------------------------------------
# 6) local.properties + ABI
# ---------------------------------------------------------------------
Write-Host ''
Write-Host '[6/7] writing local.properties ...' -ForegroundColor White
# forward slashes avoid escaping issues in a Java properties file
$sdkForProps = $SdkDir -replace '\\', '/'
"sdk.dir=$sdkForProps" | Set-Content -Encoding ASCII (Join-Path $Root 'local.properties')
Ok (Join-Path $Root 'local.properties')

# ---------------------------------------------------------------------
# 7) Build
# ---------------------------------------------------------------------
Write-Host ''
Write-Host '[7/7] running gradle assembleRelease ...' -ForegroundColor White
Write-Host '      the first run downloads many Maven deps: expect 10-30 min'
Write-Host ''

Get-VerifiedSha256 $CurlCffiWheel $CurlCffiSha256 'curl_cffi compatibility wheel'
Get-VerifiedSha256 $Img2PdfWheel $Img2PdfSha256 'img2pdf Android wheel'

Push-Location $Root
try {
    # do NOT use $args - it is a PowerShell automatic variable.
    # Gradle writes progress to stderr; merge inside cmd so that
    # ErrorActionPreference=Stop does not abort on stderr lines.
    $gradleArgs = @('assembleRelease', '--no-daemon', '--stacktrace')
    if ($Abi -eq 'arm64') {
        $gradleArgs += '-PandroidAbi=arm64-v8a'
    } elseif ($Abi -eq 'x86_64') {
        $gradleArgs += '-PandroidAbi=x86_64'
    }
    if ($Clean) { $gradleArgs = @('clean') + $gradleArgs }
    & cmd /c "`"$gradleExe`" $($gradleArgs -join ' ') 2>&1"
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}

$apk = Join-Path $Root 'app\build\outputs\apk\release\app-release.apk'
Write-Host ''
if ($code -eq 0 -and (Test-Path $apk)) {
    $size = [math]::Round((Get-Item $apk).Length / 1MB, 1)
    Write-Host '============================================================' -ForegroundColor Green
    Write-Host '  [SUCCESS] APK built' -ForegroundColor Green
    Write-Host '============================================================' -ForegroundColor Green
    Write-Host "  file : $apk"
    Write-Host "  size : $size MB"
    Write-Host ''
    Write-Host '  install on a device with USB debugging enabled:'
    Write-Host "    `"$SdkDir\platform-tools\adb.exe`" install -r `"$apk`""
    Write-Host ''
    exit 0
} else {
    Write-Host '============================================================' -ForegroundColor Red
    Write-Host "  [FAIL] gradle exited with code $code" -ForegroundColor Red
    Write-Host '============================================================' -ForegroundColor Red
    Write-Host '  common causes:'
    Write-Host '    * buildPython cannot find Python 3.11 -> set an absolute path'
    Write-Host '      in app/build.gradle, key: chaquopy.defaultConfig.buildPython'
    Write-Host '    * Maven dependency download failed -> use a mirror or a proxy'
    Write-Host '    * cmdline-tools link expired -> update $CmdlineUrl'
    Write-Host ''
    exit 1
}
