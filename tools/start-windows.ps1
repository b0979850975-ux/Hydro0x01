$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$backendEnv = Join-Path $backend '.env'
$backendProcess = $null
$frontendProcess = $null
$jobHandle = [IntPtr]::Zero

function Show-SetupError([string]$message) {
    Write-Host "`n[ERROR] $message" -ForegroundColor Red
    Write-Host 'Read docs/WINDOWS_QUICKSTART.md for setup instructions.' -ForegroundColor Yellow
}

try {
    if (-not (Get-Command node.exe -ErrorAction SilentlyContinue) -or
        -not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
        throw 'Node.js (including npm) is not installed or is not on PATH. Install Node.js 20 or newer, then reopen this window.'
    }
    if (-not (Test-Path (Join-Path $backend 'package.json')) -or
        -not (Test-Path (Join-Path $frontend 'package.json'))) {
        throw 'Could not find backend or frontend package.json. Run this script from the repository checkout.'
    }
    if (-not (Test-Path $backendEnv)) {
        throw 'backend/.env is missing. Copy backend/.env.example to backend/.env, configure the database, InfluxDB, MQTT, and a unique JWT_SECRET, then run this script again.'
    }

    foreach ($project in @($backend, $frontend)) {
        if (-not (Test-Path (Join-Path $project 'node_modules'))) {
            Write-Host "Installing npm dependencies in $([IO.Path]::GetFileName($project)) (first run only)..." -ForegroundColor Cyan
            Push-Location $project
            try {
                & npm.cmd ci
                if ($LASTEXITCODE -ne 0) { throw "npm ci failed in $project (exit code $LASTEXITCODE)." }
            }
            finally { Pop-Location }
        }
    }

    # Put both dev servers and their descendants in a Windows job. Windows closes
    # the job handle when this launcher is terminated, which kills the services
    # even if the console window is closed via its X button.
    if (-not ('HydroponicOne.WindowsJob' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace HydroponicOne {
    public static class WindowsJob {
        [StructLayout(LayoutKind.Sequential)]
        struct BasicLimitInformation {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct IoCounters {
            public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
            public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct ExtendedLimitInformation {
            public BasicLimitInformation BasicLimitInformation;
            public IoCounters IoInfo;
            public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CloseHandle(IntPtr handle);
        public static IntPtr CreateKillOnCloseJob() {
            IntPtr job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
            ExtendedLimitInformation limits = new ExtendedLimitInformation();
            limits.BasicLimitInformation.LimitFlags = 0x00002000; // KILL_ON_JOB_CLOSE
            int size = Marshal.SizeOf(typeof(ExtendedLimitInformation));
            IntPtr buffer = Marshal.AllocHGlobal(size);
            try {
                Marshal.StructureToPtr(limits, buffer, false);
                if (!SetInformationJobObject(job, 9, buffer, (uint)size))
                    throw new System.ComponentModel.Win32Exception();
            } catch { CloseHandle(job); throw; }
            finally { Marshal.FreeHGlobal(buffer); }
            return job;
        }
        public static void Assign(IntPtr job, IntPtr process) {
            if (!AssignProcessToJobObject(job, process))
                throw new System.ComponentModel.Win32Exception();
        }
        public static void Close(IntPtr job) { if (job != IntPtr.Zero) CloseHandle(job); }
    }
}
'@
    }
    $jobHandle = [HydroponicOne.WindowsJob]::CreateKillOnCloseJob()

    $comspec = $env:ComSpec
    $backendProcess = Start-Process -FilePath $comspec -ArgumentList @('/d', '/s', '/c', '"npm run dev"') -WorkingDirectory $backend -NoNewWindow -PassThru
    [HydroponicOne.WindowsJob]::Assign($jobHandle, $backendProcess.Handle)
    $frontendProcess = Start-Process -FilePath $comspec -ArgumentList @('/d', '/s', '/c', '"npm run dev -- --host 127.0.0.1"') -WorkingDirectory $frontend -NoNewWindow -PassThru
    [HydroponicOne.WindowsJob]::Assign($jobHandle, $frontendProcess.Handle)

    $dashboardUrl = 'http://localhost:5173'
    Write-Host 'Starting HydroponicOne backend and dashboard...' -ForegroundColor Cyan
    Write-Host 'Keep this window open while using the dashboard. Press Ctrl+C or close this window to stop both servers.' -ForegroundColor Yellow

    $deadline = (Get-Date).AddSeconds(90)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if ($backendProcess.HasExited) { throw "Backend exited during startup (exit code $($backendProcess.ExitCode)). Check backend/.env and ensure PostgreSQL, InfluxDB, and an MQTT broker are running." }
        if ($frontendProcess.HasExited) { throw "Frontend exited during startup (exit code $($frontendProcess.ExitCode))." }
        try {
            $response = Invoke-WebRequest -Uri $dashboardUrl -TimeoutSec 2 -UseBasicParsing
            if ($response.StatusCode -eq 200) { $ready = $true; break }
        } catch { }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Dashboard did not become ready within 90 seconds. Check the server output and ensure port 5173 is available.' }

    Start-Process $dashboardUrl
    Write-Host "Dashboard opened at $dashboardUrl" -ForegroundColor Green
    while (-not $backendProcess.HasExited -and -not $frontendProcess.HasExited) {
        Start-Sleep -Seconds 1
    }
    if ($backendProcess.HasExited) { Write-Host "Backend stopped (exit code $($backendProcess.ExitCode))." -ForegroundColor Yellow }
    if ($frontendProcess.HasExited) { Write-Host "Frontend stopped (exit code $($frontendProcess.ExitCode))." -ForegroundColor Yellow }
}
catch {
    Show-SetupError $_.Exception.Message
}
finally {
    foreach ($process in @($frontendProcess, $backendProcess)) {
        if ($null -ne $process) {
            try {
                if (-not $process.HasExited) {
                    & taskkill.exe /PID $process.Id /T /F 2>$null | Out-Null
                }
            } catch { }
        }
    }
    if ($jobHandle -ne [IntPtr]::Zero) {
        [HydroponicOne.WindowsJob]::Close($jobHandle)
    }
}
