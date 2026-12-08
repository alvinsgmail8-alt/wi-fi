@echo off
chcp 65001 >nul
title Noutbukni tekshirish va tuzatish
cd /d "%~dp0"

:: Administrator huquqini so'rash
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Administrator huquqi so'ralmoqda...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo ============================================================
echo  Noutbuk avtomatik tekshiriladi va tuzatiladi.
echo  Taxminan 1-1.5 soat. Noutbukni zaryadkaga ulang,
echo  yopmang va uyqu rejimiga qo'ymang.
echo  Hamma narsa natijalar\ papkasiga yoziladi.
echo ============================================================
echo.

:: Ish davomida uxlab qolmasin
set OLDSTANDBY=
for /f %%v in ('powershell -NoProfile -Command "$l = @(powercfg /q SCHEME_CURRENT SUB_SLEEP STANDBYIDLE | Where-Object { $_ -match ':\s*0x[0-9a-fA-F]+\s*$' }); if ($l.Count -ge 2) { [Convert]::ToInt32(($l[-2] -replace '^.*:\s*0x',''), 16) }"') do set OLDSTANDBY=%%v
powercfg /change standby-timeout-ac 0 >nul

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0noutbuk-tekshir.ps1" -Auto
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0wifi-diag.ps1" -Auto

if defined OLDSTANDBY (
    powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP STANDBYIDLE %OLDSTANDBY% >nul
    powercfg /setactive SCHEME_CURRENT >nul
)

echo.
echo ============================================================
echo  TAYYOR. natijalar\ papkasidagi noutbuk_hisobot_*.md va
echo  taqqoslash_*.md fayllarini Claude'ga yuboring.
echo  Agar "qayta yuklang" deyilgan bo'lsa - noutbukni qayta yuklang.
echo ============================================================
explorer "%~dp0natijalar"
pause
