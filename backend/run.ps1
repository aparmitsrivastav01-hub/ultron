$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Set-GnaniKey {
    $secure = Read-Host "Paste your Gnani API key (hidden while you type)" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        $key = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    }
    finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }

    $key = $key.Trim()
    if ([string]::IsNullOrWhiteSpace($key)) {
        Write-Host "No key entered. backend/.env was left unchanged."
        return $false
    }

    $content = Get-Content ".env" -Raw
    $safeKey = $key.Replace('$', '$$')

    if ($content -match "(?m)^\s*GNANI_API_KEY\s*=") {
        $content = [regex]::Replace($content, "(?m)^\s*GNANI_API_KEY\s*=.*$", "GNANI_API_KEY=$safeKey")
    }
    else {
        $content = $content.TrimEnd() + "`r`nGNANI_API_KEY=$safeKey`r`n"
    }

    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot ".env"), $content, $utf8)

    Write-Host "Saved your key to backend/.env"
    return $true
}

if (-not (Test-Path ".venv")) {
    py -3 -m venv .venv
}

& ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created backend/.env from the example settings."
}

$needsKey = Select-String -Path ".env" -Pattern "^\s*GNANI_API_KEY\s*=\s*(replace_with_your_gnani_api_key)?\s*$" -Quiet

if ($needsKey) {
    Write-Host ""
    Write-Host "No Gnani API key is set yet."
    if (-not (Set-GnaniKey)) { exit 0 }
    Write-Host ""
}

& ".\.venv\Scripts\python.exe" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
