# One-click launcher for ULTRON (FastAPI companion + Next.js server + native Tauri app).
# Starts only missing services, waits until both are healthy, launches ultron.exe,
# and stops the services it started when ULTRON closes.

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $RepoRoot "backend"
$BackendPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$NextBin = Join-Path $RepoRoot "node_modules\next\dist\bin\next"
$TauriExe = Join-Path $env:USERPROFILE ".cargo\target\ultron\debug\ultron.exe"
$LogFile = Join-Path $RepoRoot ".ultron-launcher.log"

$StartedBackend = $null
$StartedFrontend = $null

function Write-Log([string]$Message) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Message"
    Add-Content -Path $LogFile -Value $line -ErrorAction SilentlyContinue
}

function Show-ErrorBox([string]$Message) {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(
            $Message,
            "ULTRON Launcher",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        ) | Out-Null
    } catch {
        Write-Error $Message
    }
}

function Test-HttpOk([string]$Url, [int]$TimeoutSeconds = 8) {
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSeconds
        return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
    } catch {
        return $false
    }
}

function Wait-ForUrl([string]$Url, [int]$TimeoutSeconds) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-HttpOk $Url 10) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Stop-ProcessTree($Process) {
    if ($null -eq $Process) { return }
    try {
        if (-not $Process.HasExited) {
            Start-Process -FilePath "taskkill.exe" -ArgumentList "/PID $($Process.Id) /T /F" -WindowStyle Hidden -Wait | Out-Null
        }
    } catch {
        Write-Log "Cleanup warning for PID $($Process.Id): $($_.Exception.Message)"
    }
}

try {
    "" | Set-Content -Path $LogFile -Encoding UTF8
    Write-Log "Starting ULTRON from $RepoRoot"

    # Prevent launching a duplicate ULTRON window if one is already running.
    $existingUltron = Get-Process -Name "ultron" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($existingUltron) {
        Write-Log "ULTRON is already running (PID $($existingUltron.Id)). Focusing existing window."
        Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WinFocus {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@ -ErrorAction SilentlyContinue
        if ($existingUltron.MainWindowHandle -ne [IntPtr]::Zero) {
            [WinFocus]::ShowWindow($existingUltron.MainWindowHandle, 9) | Out-Null
            [WinFocus]::SetForegroundWindow($existingUltron.MainWindowHandle) | Out-Null
        }
        exit 0
    }

    # 1. Start FastAPI companion on 127.0.0.1:8000 if not already responding.
    if (-not (Test-HttpOk "http://127.0.0.1:8000/api/v1/computer/status" 2)) {
        if (-not (Test-Path $BackendPython)) {
            throw "Python venv not found at $BackendPython. Run backend setup first."
        }
        Write-Log "Starting FastAPI backend on 127.0.0.1:8000..."
        $StartedBackend = Start-Process `
            -FilePath $BackendPython `
            -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
            -WorkingDirectory $BackendDir `
            -WindowStyle Hidden `
            -PassThru
    } else {
        Write-Log "FastAPI backend already running."
    }

    # 2. Start Next.js dev server on localhost:3000 if not already responding.
    if (-not (Test-HttpOk "http://127.0.0.1:3000/api/assistant/messages" 2)) {
        $nodeCmd = (Get-Command "node.exe" -ErrorAction Stop).Source
        if (-not (Test-Path $NextBin)) {
            throw "Next.js binary not found at $NextBin. Run 'bun install' first."
        }
        Write-Log "Starting Next.js dev server on port 3000..."
        $StartedFrontend = Start-Process `
            -FilePath $nodeCmd `
            -ArgumentList "`"$NextBin`"", "dev", "--port", "3000" `
            -WorkingDirectory $RepoRoot `
            -WindowStyle Hidden `
            -PassThru
    } else {
        Write-Log "Next.js server already running."
    }

    # 3. Wait for both local services before launching the native window.
    if (-not (Wait-ForUrl "http://127.0.0.1:8000/api/v1/computer/status" 30)) {
        throw "FastAPI backend did not respond on http://127.0.0.1:8000 within 30 seconds."
    }
    if (-not (Wait-ForUrl "http://127.0.0.1:3000/api/assistant/messages" 60)) {
        throw "Next.js server did not respond on http://127.0.0.1:3000 within 60 seconds."
    }

    # 4. Launch native Tauri executable (fast path) or build via bun run tauri:dev.
    if (Test-Path $TauriExe) {
        Write-Log "Launching native ULTRON executable: $TauriExe"
        $appProc = Start-Process -FilePath $TauriExe -WorkingDirectory $RepoRoot -WindowStyle Hidden -PassThru
        $appProc.WaitForExit()
        Write-Log "ULTRON exited with code $($appProc.ExitCode)."
    } else {
        Write-Log "Prebuilt ultron.exe not found; falling back to bun run tauri:dev."
        $env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
        $env:CARGO_TARGET_DIR = "$env:USERPROFILE\.cargo\target\ultron"
        $bunExe = Join-Path $env:USERPROFILE ".bun\bin\bun.exe"
        if (-not (Test-Path $bunExe)) {
            throw "Neither ultron.exe nor bun.exe was found."
        }
        $appProc = Start-Process -FilePath $bunExe -ArgumentList "run", "tauri:dev" -WorkingDirectory $RepoRoot -PassThru
        $appProc.WaitForExit()
    }
} catch {
    $errMsg = $_.Exception.Message
    Write-Log "ERROR: $errMsg"
    Show-ErrorBox "ULTRON failed to start:`n`n$errMsg`n`nSee log: $LogFile"
    exit 1
} finally {
    # Stop only services started by this launcher.
    Stop-ProcessTree $StartedFrontend
    Stop-ProcessTree $StartedBackend
    Write-Log "Launcher cleanup complete."
}
