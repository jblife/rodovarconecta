# RODOVAR CONECTA — faz o portal (e o link externo) subir sozinho quando o Windows entra.
# Não precisa de administrador: cria um atalho na pasta Inicializar do usuário.
# Uso:  powershell -ExecutionPolicy Bypass -File deploy\windows\instalar-inicio-automatico.ps1 [-SemTunel] [-Remover]
param([switch]$SemTunel, [switch]$Remover)

$startup = [Environment]::GetFolderPath('Startup')
$lnk = Join-Path $startup 'RODOVAR CONECTA - servidor.lnk'
if ($Remover) {
  Remove-Item $lnk -ErrorAction SilentlyContinue
  Write-Output 'Início automático removido.'
  exit 0
}
$script = Join-Path $PSScriptRoot 'iniciar-servidor.ps1'
$arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`"" + $(if ($SemTunel) { '' } else { ' -Tunel' })
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = (Get-Command powershell.exe).Source
$s.Arguments = $arguments
$s.WorkingDirectory = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$s.WindowStyle = 7
$s.Description = 'Mantém o RODOVAR CONECTA no ar'
$s.Save()
Write-Output "Início automático criado: $lnk"
