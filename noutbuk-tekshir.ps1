#Requires -Version 5.1
<#
.SYNOPSIS
  Noutbukni umumiy tekshirish va xavfsiz tuzatish: tizim, disk, batareya, xotira, ishga tushadigan dasturlar,
  Windows Update, Defender, xato jurnallari, nosoz qurilmalar. Natija: natijalar\noutbuk_hisobot_*.md

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\noutbuk-tekshir.ps1           # tekshiradi, har bir tuzatishni so'raydi
  powershell -ExecutionPolicy Bypass -File .\noutbuk-tekshir.ps1 -Auto     # hammasini o'zi bajaradi
  powershell -ExecutionPolicy Bypass -File .\noutbuk-tekshir.ps1 -NoFix    # faqat tekshiradi, hech narsani o'zgartirmaydi
#>
[CmdletBinding()]
param(
    [switch]$Auto,
    [switch]$NoFix,
    [string]$OutDir = (Join-Path $PSScriptRoot 'natijalar')
)

$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$Stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$Report = New-Object System.Text.StringBuilder
$Findings = New-Object System.Collections.Generic.List[object]
$Done = New-Object System.Collections.Generic.List[string]

function Say([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Head([string]$t) { Write-Host ''; Write-Host ('=== ' + $t + ' ===') -ForegroundColor Cyan; [void]$Report.AppendLine("`n## $t`n") }
function Line([string]$t) { Say "  $t"; [void]$Report.AppendLine("- $t") }
function Find([string]$sev, [string]$what, [string]$fix) {
    $Findings.Add([pscustomobject]@{ Daraja = $sev; Muammo = $what; Tavsiya = $fix })
    $col = if ($sev -eq 'JIDDIY') { 'Red' } else { 'Yellow' }
    Say "  [$sev] $what" $col
}
function Test-Admin {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
function Ask([string]$q, [bool]$AutoAnswer = $true) {
    if ($Auto) {
        $ans = if ($AutoAnswer) { 'ha' } else { "yo'q" }
        Say "$q [avtomatik: $ans]" DarkCyan
        return $AutoAnswer
    }
    while ($true) {
        $a = (Read-Host "$q [ha/yo'q]").Trim().ToLower()
        if ($a -match '^(h|ha|да|д)$') { return $true }
        if ($a -match "^(y|yoq|yo'q|n|no|нет|н)$") { return $false }
        Say "  'ha' yoki 'yo'q' deb yozing." Yellow
    }
}
function Try-Get([scriptblock]$sb) { try { & $sb } catch { $null } }
function GB($b) { [math]::Round($b / 1GB, 1) }

$IsAdmin = Test-Admin

# ======================================================================= 1. TEKSHIRUV
function Invoke-Check {
    Head '1. Tizim'
    $os = Try-Get { Get-CimInstance Win32_OperatingSystem }
    $cs = Try-Get { Get-CimInstance Win32_ComputerSystem }
    $cpu = Try-Get { Get-CimInstance Win32_Processor | Select-Object -First 1 }
    $bios = Try-Get { Get-CimInstance Win32_BIOS }
    if ($cs) { Line ("Noutbuk: {0} {1}" -f $cs.Manufacturer, $cs.Model) }
    if ($os) {
        Line ("Windows: {0} (build {1})" -f $os.Caption, $os.BuildNumber)
        $up = (Get-Date) - $os.LastBootUpTime
        Line ("Oxirgi qayta yuklashdan beri: {0} kun {1} soat" -f $up.Days, $up.Hours)
        if ($up.TotalDays -gt 7) { Find 'ORTA' "Noutbuk $([int]$up.TotalDays) kundan beri qayta yuklanmagan (Tezkor ishga tushirish/uyqu)" "Haftada kamida bir marta 'Qayta yuklash' (Restart) qiling." }
    }
    if ($cpu) { Line ("Protsessor: {0}, {1} yadro / {2} oqim" -f $cpu.Name.Trim(), $cpu.NumberOfCores, $cpu.NumberOfLogicalProcessors) }
    if ($bios) { Line ("BIOS: {0}, sana {1:yyyy-MM-dd}" -f $bios.SMBIOSBIOSVersion, $bios.ReleaseDate) }

    Head '2. Operativ xotira (RAM) va protsessor yuki'
    if ($os -and $cs) {
        $tot = $cs.TotalPhysicalMemory; $free = $os.FreePhysicalMemory * 1KB
        $usedPct = [math]::Round(100 * ($tot - $free) / $tot)
        Line ("RAM: {0} GB, band {1}%" -f (GB $tot), $usedPct)
        if ((GB $tot) -lt 7.5) { Find 'ORTA' "RAM kam: $(GB $tot) GB" "Brauzerda tablarni kamaytiring; imkon bo'lsa RAM'ni 16 GB gacha oshiring." }
        if ($usedPct -ge 85) { Find 'ORTA' "RAM $usedPct% band" "Ko'p xotira olayotgan dasturlarni yoping (pastdagi ro'yxat)." }
    }
    $load = Try-Get { (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average }
    if ($null -ne $load) { Line "Protsessor yuki hozir: $load%"; if ($load -ge 80) { Find 'ORTA' "Protsessor $load% band (hech narsa qilmayotgan paytda)" "Pastdagi ro'yxatdagi eng ko'p yuklovchi dasturni tekshiring." } }
    $procs = Try-Get { Get-Process | Where-Object { $_.Id -ne 0 } }
    if ($procs) {
        Say '  Eng ko''p xotira oladigan 10 ta jarayon:'
        [void]$Report.AppendLine("`n| Jarayon | RAM, MB | CPU, s |`n|---|---|---|")
        $procs | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 | ForEach-Object {
            $mb = [math]::Round($_.WorkingSet64 / 1MB); $c = [math]::Round($_.CPU)
            Say ("    {0,-30} {1,6} MB  {2,6} s CPU" -f $_.ProcessName, $mb, $c)
            [void]$Report.AppendLine("| $($_.ProcessName) | $mb | $c |")
        }
    }

    Head '3. Disklar'
    Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction SilentlyContinue | ForEach-Object {
        $pct = if ($_.Size) { [math]::Round(100 * $_.FreeSpace / $_.Size) } else { 0 }
        Line ("{0} {1} GB dan {2} GB bo'sh ({3}%)" -f $_.DeviceID, (GB $_.Size), (GB $_.FreeSpace), $pct)
        if ($_.DeviceID -eq $env:SystemDrive -and ($pct -lt 15 -or (GB $_.FreeSpace) -lt 20)) {
            Find 'JIDDIY' "Tizim diskida joy kam: $(GB $_.FreeSpace) GB ($pct%)" "Vaqtinchalik fayllar tozalanadi; keraksiz katta fayl/dasturlarni o'chiring (Sozlamalar > Tizim > Xotira)."
        }
    }
    $pd = Try-Get { Get-PhysicalDisk }
    foreach ($d in @($pd)) {
        if (-not $d) { continue }
        $rel = Try-Get { $d | Get-StorageReliabilityCounter }
        $wear = if ($rel -and $null -ne $rel.Wear) { ", eskirish $($rel.Wear)%" } else { '' }
        $temp = if ($rel -and $rel.Temperature) { ", harorat $($rel.Temperature) C" } else { '' }
        Line ("Fizik disk: {0} ({1}, {2} GB) - holati: {3}{4}{5}" -f $d.FriendlyName, $d.MediaType, (GB $d.Size), $d.HealthStatus, $wear, $temp)
        if ($d.HealthStatus -and $d.HealthStatus -ne 'Healthy') { Find 'JIDDIY' "Disk '$($d.FriendlyName)' holati: $($d.HealthStatus)" "MUHIM fayllaringizni DARHOL zaxiralang (fleshka/bulut) va diskni almashtiring." }
        if ($rel -and $rel.Wear -ge 80) { Find 'JIDDIY' "SSD $($rel.Wear)% eskirgan" "Zaxira oling va SSD almashtirishni rejalashtiring." }
        if ($d.MediaType -eq 'HDD') { Find 'ORTA' "Tizim oddiy HDD da ishlayapti (sekin)" "SSD ga almashtirish noutbukni bir necha barobar tezlashtiradi." }
    }
    $smart = Try-Get { Get-CimInstance -Namespace root\wmi -ClassName MSStorageDriver_FailurePredictStatus -ErrorAction Stop }
    foreach ($s in @($smart)) { if ($s -and $s.PredictFailure) { Find 'JIDDIY' 'SMART disk ishdan chiqishini bashorat qilyapti' 'Fayllarni darhol zaxiralang, diskni almashtiring.' } }

    Head '4. Batareya'
    $bat = Try-Get { Get-CimInstance Win32_Battery }
    if (-not $bat) { Line 'Batareya topilmadi (yoki statsionar kompyuter).' }
    else {
        Line ("Zaryad: {0}%" -f $bat.EstimatedChargeRemaining)
        $xml = Join-Path $env:TEMP "bat_$Stamp.xml"
        powercfg /batteryreport /xml /output "$xml" 2>$null | Out-Null
        $html = Join-Path $OutDir "batareya_$Stamp.html"
        powercfg /batteryreport /output "$html" 2>$null | Out-Null
        if (Test-Path $xml) {
            try {
                [xml]$bx = Get-Content $xml -Raw
                $b = @($bx.BatteryReport.Batteries.Battery)[0]
                $design = [double]$b.DesignCapacity; $full = [double]$b.FullChargeCapacity
                if ($design -gt 0) {
                    $health = [math]::Round(100 * $full / $design)
                    Line ("Batareya sig'imi: zavoddagi {0} mWh, hozir {1} mWh -> salomatligi {2}%, sikllar: {3}" -f $design, $full, $health, $b.CycleCount)
                    if ($health -lt 60) { Find 'JIDDIY' "Batareya $health% gacha eskirgan" 'Batareyani almashtirish kerak (rasmiy servis).' }
                    elseif ($health -lt 80) { Find 'ORTA' "Batareya $health% gacha eskirgan" "Ishlab chiqaruvchi ilovasida (Lenovo Vantage, MyASUS, HP, Dell) zaryadni 80% da cheklash rejimini yoqing." }
                }
            } catch {}
            Remove-Item $xml -Force -ErrorAction SilentlyContinue
        }
        if (Test-Path $html) { Line "Batafsil batareya hisoboti: $html" }
    }

    Head '5. Quvvat rejasi'
    $plan = (powercfg /getactivescheme) -join ' '
    Line ("Faol reja: " + ($plan -replace '^.*?:\s*', ''))
    if ($plan -match 'a1841308-3541-4fab-bc81-f71556f20b4a') { Find 'ORTA' "'Quvvat tejash' (Power saver) rejasi yoqilgan - noutbuk sekin ishlaydi" "'Muvozanatli' (Balanced) rejaga o'tkaziladi." }

    Head '6. Windows bilan birga ishga tushadigan dasturlar'
    $st = @(Try-Get { Get-CimInstance Win32_StartupCommand } | Where-Object { $_ })
    Line "Soni: $($st.Count)"
    foreach ($s in $st) { Say ("    {0} - {1}" -f $s.Name, $s.Location) DarkGray; [void]$Report.AppendLine("  - $($s.Name) ($($s.Location))") }
    if ($st.Count -gt 12) { Find 'ORTA' "Avtoyuklashda $($st.Count) ta dastur - yoqilish sekinlashadi" "Vazifalar dispetcheri (Ctrl+Shift+Esc) > Avtoyuklash: keraksizlarini 'O'chirish' qiling. Antivirus va drayver dasturlariga tegmang." }

    Head '7. Xavfsizlik (Windows Defender)'
    $mp = Try-Get { Get-MpComputerStatus -ErrorAction Stop }
    if (-not $mp) { Line "Defender holatini o'qib bo'lmadi (boshqa antivirus o'rnatilgan bo'lishi mumkin)." }
    else {
        Line ("Real vaqt himoyasi: {0}; bazalar yoshi: {1} kun; oxirgi tez skan: {2}" -f $mp.RealTimeProtectionEnabled, $mp.AntivirusSignatureAge, $mp.QuickScanEndTime)
        if (-not $mp.RealTimeProtectionEnabled) { Find 'JIDDIY' "Real vaqt himoyasi o'chiq" "Windows Xavfsizlik > Viruslardan himoya > Real vaqt himoyasini yoqing." }
        if ($mp.AntivirusSignatureAge -gt 3) { Find 'ORTA' "Antivirus bazalari $($mp.AntivirusSignatureAge) kunlik" 'Bazalar yangilanadi.' }
    }
    $threats = @(Try-Get { Get-MpThreatDetection -ErrorAction Stop } | Where-Object { $_ })
    if ($threats.Count) { Find 'JIDDIY' "Defender $($threats.Count) ta tahdid topgan" "Windows Xavfsizlik > Himoya tarixi'ni ko'ring." }

    Head '8. Windows Update'
    $pending = $null
    try {
        $sess = New-Object -ComObject Microsoft.Update.Session
        Say '  Yangilanishlar qidirilmoqda (1-3 daqiqa)...'
        $res = $sess.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and Type='Software'")
        $pending = $res.Updates.Count
        Line "O'rnatilmagan yangilanishlar: $pending"
        foreach ($u in $res.Updates) { Say "    $($u.Title)" DarkGray; [void]$Report.AppendLine("  - $($u.Title)") }
        if ($pending -gt 0) { Find 'ORTA' "$pending ta yangilanish o'rnatilmagan" "O'rnatiladi." }
    } catch { Line "Windows Update'ni tekshirib bo'lmadi: $($_.Exception.Message)" }
    if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') {
        Find 'ORTA' 'Yangilanishlar qayta yuklashni kutyapti' 'Noutbukni qayta yuklang.'
    }

    Head "9. Nosoz qurilmalar (drayver muammolari)"
    $bad = @(Try-Get { Get-PnpDevice -PresentOnly -ErrorAction Stop | Where-Object { $_.Status -in 'Error', 'Degraded', 'Unknown' } } | Where-Object { $_ })
    if (-not $bad.Count) { Line "Hamma qurilmalar ishlayapti." }
    foreach ($d in $bad) { Find 'ORTA' "Qurilma ishlamayapti: $($d.FriendlyName) ($($d.Class), holati $($d.Status))" "Noutbuk ishlab chiqaruvchisi sahifasidan drayverini o'rnating." }

    Head '10. Oxirgi 7 kundagi jiddiy xatolar'
    $since = (Get-Date).AddDays(-7)
    $ev = @(Try-Get { Get-WinEvent -FilterHashtable @{ LogName = 'System'; Level = 1, 2; StartTime = $since } -MaxEvents 500 -ErrorAction Stop })
    Line "Tizim jurnalida xatolar: $($ev.Count)"
    $grp = $ev | Group-Object ProviderName, Id | Sort-Object Count -Descending | Select-Object -First 8
    foreach ($g in $grp) { $e = $g.Group[0]; $m = ($e.Message -split "`n")[0]; if ($m.Length -gt 110) { $m = $m.Substring(0, 110) + '...' }; Say ("    {0}x  {1} ({2}): {3}" -f $g.Count, $e.ProviderName, $e.Id, $m) DarkGray; [void]$Report.AppendLine("  - $($g.Count)x $($e.ProviderName) ($($e.Id)): $m") }
    $kp = @($ev | Where-Object { $_.ProviderName -eq 'Microsoft-Windows-Kernel-Power' -and $_.Id -eq 41 }).Count
    if ($kp) { Find 'JIDDIY' "$kp marta to'satdan o'chib qolgan (Kernel-Power 41)" "Qizib ketish, batareya yoki quvvat bloki muammosi bo'lishi mumkin; ventilyatsiya teshiklarini changdan tozalating." }
    $whea = @($ev | Where-Object { $_.ProviderName -match 'WHEA' }).Count
    if ($whea) { Find 'JIDDIY' "$whea ta apparat xatosi (WHEA)" "Protsessor/RAM/disk muammosi. BIOS va chipset drayverlarini yangilang; takrorlansa, servisga." }
    $disk = @($ev | Where-Object { $_.ProviderName -match '^(disk|Ntfs|stornvme|storahci)$' }).Count
    if ($disk) { Find 'JIDDIY' "$disk ta disk xatosi" "Fayllarni zaxiralang; disk tekshiriladi." }
    $bsod = @(Try-Get { Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WER-SystemErrorReporting'; StartTime = (Get-Date).AddDays(-30) } -ErrorAction Stop })
    if ($bsod.Count) { Find 'JIDDIY' "Oxirgi 30 kunda $($bsod.Count) marta 'ko'k ekran' (BSOD)" "Ko'pincha drayver sababli: Windows Update va ishlab chiqaruvchi drayverlarini yangilang." }

    Head '11. Harorat'
    $tz = @(Try-Get { Get-CimInstance -Namespace root\wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop })
    if (-not $tz.Count) { Line "Harorat datchigini Windows ko'rsatmayapti (ko'p noutbuklarda shunday)." }
    foreach ($t in $tz) {
        $c = [math]::Round($t.CurrentTemperature / 10 - 273.15)
        Line "Termal zona: $c C"
        if ($c -ge 85) { Find 'JIDDIY' "Harorat juda yuqori: $c C" "Noutbukni qattiq tekis yuzaga qo'ying; ventilyatorni changdan tozalatib, termopastani almashtiring." }
    }
}

# ======================================================================= 2. TUZATISH
function Invoke-Fix {
    if (-not $IsAdmin) { Say "`nTuzatish uchun PowerShell'ni 'Administrator sifatida' oching. Faqat tekshiruv bajarildi." Yellow; return }
    Head 'TUZATISH'

    if (Ask "  Avval Windows tiklash nuqtasi (System Restore) yaratilsinmi?") {
        try {
            Enable-ComputerRestore -Drive "$env:SystemDrive\" -ErrorAction SilentlyContinue
            New-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore' -Name SystemRestorePointCreationFrequency -Value 0 -PropertyType DWord -Force | Out-Null
            Checkpoint-Computer -Description "noutbuk-tekshir $Stamp" -RestorePointType MODIFY_SETTINGS -ErrorAction Stop
            Line 'Tiklash nuqtasi yaratildi.'; $Done.Add('Tiklash nuqtasi yaratildi')
        } catch { Line "Tiklash nuqtasini yaratib bo'lmadi: $($_.Exception.Message)" }
    }

    if (Ask "  Vaqtinchalik fayllar (Temp, Windows Update keshi, eskizlar keshi) tozalansinmi?") {
        $sysDrive = Get-PSDrive ($env:SystemDrive.TrimEnd(':'))
        $before = $sysDrive.Free
        $cut = (Get-Date).AddDays(-1)
        foreach ($p in @($env:TEMP, "$env:SystemRoot\Temp", "$env:LOCALAPPDATA\Microsoft\Windows\Explorer\thumbcache_*")) {
            Get-ChildItem -Path $p -Recurse -Force -ErrorAction SilentlyContinue |
                Where-Object { $_.LastWriteTime -lt $cut } | Sort-Object { $_.FullName.Length } -Descending |
                Remove-Item -Force -Recurse -ErrorAction SilentlyContinue
        }
        try {
            Stop-Service wuauserv, bits -Force -ErrorAction SilentlyContinue
            Get-ChildItem "$env:SystemRoot\SoftwareDistribution\Download" -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
        } finally { Start-Service bits, wuauserv -ErrorAction SilentlyContinue }
        $freed = GB ((Get-PSDrive ($env:SystemDrive.TrimEnd(':'))).Free - $before)
        Line "Tozalandi, bo'shagan joy: ~$freed GB"; $Done.Add("Vaqtinchalik fayllar tozalandi (~$freed GB)")
    }

    if (Ask "  Windows komponentlar omborini (WinSxS) tozalaysinmi? (5-15 daqiqa)") {
        Say '  DISM StartComponentCleanup...'
        Dism.exe /Online /Cleanup-Image /StartComponentCleanup | Out-Null
        Line "WinSxS tozalandi (kod $LASTEXITCODE)."; $Done.Add('WinSxS tozalandi')
    }

    if (Ask "  Windows tizim fayllari tiklansinmi? (DISM RestoreHealth + SFC, 15-40 daqiqa)") {
        Say '  DISM /RestoreHealth (internet kerak)...'
        Dism.exe /Online /Cleanup-Image /RestoreHealth
        Line "DISM RestoreHealth tugadi (kod $LASTEXITCODE)."
        Say '  sfc /scannow...'
        $sfc = (sfc /scannow) -join "`n"
        $sfc = $sfc -replace "`0", ''
        $last = ($sfc -split "`n" | Where-Object { $_.Trim() } | Select-Object -Last 2) -join ' '
        Line "SFC: $last"; $Done.Add('Tizim fayllari tekshirildi/tiklandi (DISM + SFC)')
    }

    if (Ask "  Tizim diski xatolarga tekshirilsinmi? (chkdsk /scan - faqat o'qiydi, ishni to'xtatmaydi)") {
        $out = (chkdsk $env:SystemDrive /scan) -join "`n"
        $ok = $out -match '(?i)no problems|found no|проблем не обнаружено|не обнаружила'
        Line ("chkdsk: " + $(if ($ok) { 'muammo topilmadi' } else { "natijani ko'ring - kod $LASTEXITCODE" }))
        if (-not $ok) { Find 'ORTA' 'chkdsk diskda muammo topdi' "Administrator CMD'da: chkdsk C: /f (qayta yuklashda tuzatadi)." }
        $Done.Add('Disk tekshirildi (chkdsk /scan)')
    }

    if (Ask "  Disk optimallashtirilsinmi? (SSD uchun TRIM, HDD uchun defragmentatsiya)") {
        Get-Volume -ErrorAction SilentlyContinue | Where-Object { $_.DriveType -eq 'Fixed' -and $_.DriveLetter -and $_.FileSystem -eq 'NTFS' } | ForEach-Object {
            try { Optimize-Volume -DriveLetter $_.DriveLetter -ErrorAction Stop; Line "$($_.DriveLetter): optimallashtirildi." } catch { Line "$($_.DriveLetter): $($_.Exception.Message)" }
        }
        $Done.Add('Disklar optimallashtirildi')
    }

    $plan = (powercfg /getactivescheme) -join ' '
    if ($plan -match 'a1841308-3541-4fab-bc81-f71556f20b4a' -and (Ask "  'Quvvat tejash' rejasidan 'Muvozanatli' (Balanced) rejaga o'tilsinmi?")) {
        powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e
        Line "Quvvat rejasi: Muvozanatli."; $Done.Add("Quvvat rejasi 'Muvozanatli'ga o'tkazildi")
    }

    if (Ask "  Defender bazalari yangilanib, tez skan qilinsinmi? (5-15 daqiqa)") {
        try {
            Update-MpSignature -ErrorAction Stop; Line 'Defender bazalari yangilandi.'
            Say '  Tez skan...'; Start-MpScan -ScanType QuickScan -ErrorAction Stop
            $t = @(Try-Get { Get-MpThreatDetection -ErrorAction Stop } | Where-Object { $_ })
            Line "Tez skan tugadi. Tahdidlar tarixi: $($t.Count) ta."; $Done.Add('Defender yangilandi va skan qilindi')
        } catch { Line "Defender: $($_.Exception.Message) (boshqa antivirus faol bo'lishi mumkin)." }
    }

    if (Ask "  DNS keshi tozalanib, tarmoq sozlamalari yangilansinmi? (internet 2-3 soniya uziladi)") {
        ipconfig /flushdns | Out-Null
        ipconfig /registerdns | Out-Null
        Line 'DNS keshi tozalandi.'; $Done.Add('DNS keshi tozalandi')
    }

    if (Ask "  O'rnatilmagan Windows yangilanishlari o'rnatilsinmi? (10-60 daqiqa, qayta yuklash so'ralishi mumkin)") {
        try {
            $sess = New-Object -ComObject Microsoft.Update.Session
            $res = $sess.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and Type='Software'")
            $coll = New-Object -ComObject Microsoft.Update.UpdateColl
            foreach ($u in $res.Updates) {
                if ($u.InstallationBehavior.CanRequestUserInput) { continue }
                # Windows'ning yangi versiyasiga ko'tarish va sinov (Preview) yangilanishlari o'rnatilmaydi
                $cats = @(foreach ($c in $u.Categories) { $c.Name })
                if ($cats -contains 'Upgrades' -or $u.Title -match '(?i)preview') { Say "    O'tkazildi: $($u.Title)" DarkGray; continue }
                if (-not $u.EulaAccepted) { $u.AcceptEula() }; [void]$coll.Add($u)
            }
            if ($coll.Count -eq 0) { Line "O'rnatiladigan yangilanish yo'q." }
            else {
                Say "  $($coll.Count) ta yangilanish yuklab olinmoqda..."
                $dl = $sess.CreateUpdateDownloader(); $dl.Updates = $coll; [void]$dl.Download()
                Say '  O''rnatilmoqda...'
                $inst = $sess.CreateUpdateInstaller(); $inst.Updates = $coll; $r = $inst.Install()
                Line ("Yangilanishlar o'rnatildi: natija kodi {0} (2 = muvaffaqiyatli), qayta yuklash kerak: {1}" -f $r.ResultCode, $r.RebootRequired)
                $Done.Add("$($coll.Count) ta Windows yangilanishi o'rnatildi")
                if ($r.RebootRequired) { $script:NeedReboot = $true }
            }
        } catch { Line "Yangilanishlarni o'rnatib bo'lmadi: $($_.Exception.Message)" }
    }
}

# ======================================================================= ASOSIY
$NeedReboot = $false
[void]$Report.AppendLine("# Noutbuk hisoboti - $(Get-Date -Format 'yyyy-MM-dd HH:mm')")
if (-not $IsAdmin) { Say "Eslatma: Administrator emas - ba'zi tekshiruvlar va barcha tuzatishlar o'tkazib yuboriladi." Yellow }
Invoke-Check
if (-not $NoFix) { Invoke-Fix }

Head 'XULOSA'
if ($Findings.Count) {
    [void]$Report.AppendLine("| Daraja | Muammo | Tavsiya |`n|---|---|---|")
    foreach ($f in ($Findings | Sort-Object { if ($_.Daraja -eq 'JIDDIY') { 0 } else { 1 } })) {
        $col = if ($f.Daraja -eq 'JIDDIY') { 'Red' } else { 'Yellow' }
        Say "  [$($f.Daraja)] $($f.Muammo)" $col; Say "      -> $($f.Tavsiya)"
        [void]$Report.AppendLine("| $($f.Daraja) | $($f.Muammo) | $($f.Tavsiya) |")
    }
} else { Line 'Jiddiy muammo topilmadi.' }
if ($Done.Count) { [void]$Report.AppendLine("`n**Bajarilgan ishlar:**`n"); foreach ($d in $Done) { Say "  + $d" Green; [void]$Report.AppendLine("- $d") } }
if ($NeedReboot) { Say "`n  Yangilanishlar uchun noutbukni QAYTA YUKLANG." Yellow; [void]$Report.AppendLine("`n**Noutbukni qayta yuklang.**") }

$path = Join-Path $OutDir "noutbuk_hisobot_$Stamp.md"
$Report.ToString() | Set-Content -Path $path -Encoding UTF8
Say "`n  Hisobot saqlandi: $path" Cyan
