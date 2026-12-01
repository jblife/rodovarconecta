# RODOVAR CONECTA — link externo HTTPS (Cloudflare Tunnel rápido, sem conta).
# Reinicia sozinho e grava o link atual na Área de Trabalho.
# Para um endereço fixo (ex.: portal.rodovar.com.br) use um túnel nomeado com conta Cloudflare.
$ErrorActionPreference = 'Continue'
$app = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSCommandPath))
$logs = Join-Path $app 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$cf = Join-Path $env:LOCALAPPDATA 'cloudflared\cloudflared.exe'
$port = 3000
$envFile = Join-Path $app '.env'
if (Test-Path $envFile) {
  $m = Select-String -Path $envFile -Pattern '^\s*PORT\s*=\s*"?(\d+)' | Select-Object -First 1
  if ($m) { $port = [int]$m.Matches[0].Groups[1].Value }
}
$desktop = [Environment]::GetFolderPath('Desktop')
$linkFile = Join-Path $desktop 'RODOVAR - link externo.txt'

$mutex = New-Object System.Threading.Mutex($false, 'Global\RodovarConectaTunel')
if (-not $mutex.WaitOne(0)) { exit 0 }

while ($true) {
  $log = Join-Path $logs 'tunel.log'
  if (Test-Path $log) { Move-Item $log (Join-Path $logs 'tunel-anterior.log') -Force }
  $p = Start-Process -FilePath $cf -ArgumentList @('tunnel', '--no-autoupdate', '--url', "http://localhost:$port") `
       -RedirectStandardError $log -RedirectStandardOutput (Join-Path $logs 'tunel-out.log') -WindowStyle Hidden -PassThru
  $url = $null
  for ($i = 0; $i -lt 60 -and -not $url -and -not $p.HasExited; $i++) {
    Start-Sleep -Seconds 2
    $hit = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($hit) { $url = $hit.Matches[0].Value }
  }
  if ($url) {
    $texto = @"
RODOVAR CONECTA — link para acessar de fora da empresa
$url

Atualizado em $(Get-Date -Format 'dd/MM/yyyy HH:mm'). O link muda se o computador ou o túnel reiniciar.
Na rede da empresa também funciona: http://$((Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1).IPAddress):$port
"@
    Set-Content -Path $linkFile -Value $texto -Encoding UTF8
  }
  $p.WaitForExit()
  Start-Sleep -Seconds 5
}
