# RODOVAR CONECTA — gera o pacote de DADOS para levar ao servidor novo.
# Rode nesta máquina (onde o portal está hoje), na pasta do projeto:
#   powershell -ExecutionPolicy Bypass -File deploy\windows\empacotar-dados.ps1
#
# Gera: RODOVAR-CONECTA-dados-AAAAMMDD-HHMM.tar.gz (na pasta Downloads)
# Contém: data\ (usuários, fretes, pagamentos, anexos, mural, timeline, RH criptografado...) e public\uploads\ (fotos).
# NÃO contém: listas de senhas provisórias, cópias .bak, segredo de sessão.
# ARQUIVO SIGILOSO: envie só para o servidor (scp/WinSCP). Nunca por e-mail, WhatsApp ou GitHub.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
if (-not (Test-Path 'data\rodovar-server-db.json')) { throw "Pasta data\ não encontrada em $root" }

$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$out = Join-Path $env:USERPROFILE "Downloads\RODOVAR-CONECTA-dados-$stamp.tar.gz"
$paths = @('data')
if (Test-Path 'public\uploads') { $paths += 'public/uploads' }

Write-Host "Empacotando: $($paths -join ', ')" -ForegroundColor Yellow
& "$env:SystemRoot\System32\tar.exe" -czf $out `
  --exclude 'data/senhas-*.json' --exclude 'data/*.bak' --exclude 'data/.session-secret' `
  --exclude 'data/logs' --exclude '*.tmp' @paths
if ($LASTEXITCODE -ne 0) { throw "tar falhou (código $LASTEXITCODE)" }

$size = [math]::Round((Get-Item $out).Length / 1MB, 1)
$hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
Write-Host ""
Write-Host "Pronto: $out ($size MB)" -ForegroundColor Green
Write-Host "SHA-256: $hash"
Write-Host "Confira no servidor com: sha256sum $(Split-Path -Leaf $out)"
Write-Host "Guarde também a chave do RH (data\rh-external\encryption.key) num cofre de senhas." -ForegroundColor Yellow
