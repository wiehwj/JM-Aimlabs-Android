@echo off
REM =====================================================================
REM JMComic Android APK builder - launcher.
REM ASCII only: Windows CMD parses .bat as GBK, non-ASCII would break it.
REM
REM   build_apk.bat            -> arm64-v8a (default release build)
REM   build_apk.bat arm64      -> arm64-v8a explicitly
REM   build_apk.bat x86_64     -> emulator only
REM   build_apk.bat clean      -> clean build
REM =====================================================================
setlocal

set ARGS=
if /I "%~1"=="arm64"  set ARGS=-Abi arm64
if /I "%~1"=="x86_64" set ARGS=-Abi x86_64
if /I "%~1"=="clean"  set ARGS=-Clean

echo ============================================================
echo   JMComic GUI - Android APK Builder
echo ============================================================
echo   Project: %~dp0
echo   Args   : %ARGS%
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build_apk.ps1" %ARGS%
set RC=%ERRORLEVEL%

echo.
if "%RC%"=="0" (
    echo [OK] Done. See android\app\build\outputs\apk\release\app-release.apk
) else (
    echo [FAIL] Exit code %RC%
)

if not defined NO_PAUSE pause
endlocal
exit /b %RC%
