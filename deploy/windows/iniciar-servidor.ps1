# =============================================================================
# RODOVAR CONECTA — mantém o portal no ar em um PC/servidor Windows.
#   - Sobe o portal em modo produção (npm start) e reinicia sozinho se cair
#   - Com -Tunel: abre também o link externo HTTPS (Cloudflare) e grava o
#     endereço atual na Área de Trabalho ("RODOVAR - link externo.txt")
# Uso:  powershell -ExecutionPolicy Bypass -File deploy\windows\iniciar-servidor.ps1 [-Tunel]
# =============================================================================
param([switch]$Tunel)

$ErrorActionPreference = 'Continue'
$app = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSCommandPath))
Set-Location $app
$logs = Join-Path $app 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

function Write-Log([string]$msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'dd/MM/yyyy HH:mm:ss'), $msg
  Add-Content -Path (Join-Path $logs 'monitor.log') -Value $line -Encoding UTF8
}

# Evita duas cópias rodando ao mesmo tempo
$mutex = New-Object System.Threading.Mutex($false, 'Global\RodovarConectaServidor')
if (-not $mutex.WaitOne(0)) { Write-Log 'Já existe um monitor rodando; saindo.'; exit 0 }

if (-not (Test-Path (Join-Path $app 'dist\index.html'))) {
  Write-Log 'Build não encontrado: gerando (npm run build)...'
  cmd /c "npm run build >> `"$logs\build.log`" 2>&1"
}

if ($Tunel) {
  $cf = Join-Path $env:LOCALAPPDATA 'cloudflared\cloudflared.exe'
  if (Test-Path $cf) {
    $tunelScript = Join-Path $PSScriptRoot 'iniciar-tunel.ps1'
    Start-Process powershell -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$tunelScript`"")
    Write-Log 'Túnel externo iniciado.'
  } else {
    Write-Log "cloudflared não encontrado em $cf; link externo não iniciado."
  }
}

Write-Log "Monitor iniciado em $app"
while ($true) {
  Write-Log 'Iniciando portal (npm start)...'
  cmd /c "npm start >> `"$logs\portal.log`" 2>&1"
  Write-Log "Portal parou (código $LASTEXITCODE). Reiniciando em 5 s..."
  Start-Sleep -Seconds 5
}
