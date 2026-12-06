# Faz o RODOVAR CONECTA (porta 3001) subir sozinho quando este computador ligar/entrar no Windows.
# Rode UMA vez, no PowerShell, dentro da pasta do projeto:  powershell -ExecutionPolicy Bypass -File scripts\instalar-inicio-automatico.ps1
# Para remover:  Unregister-ScheduledTask -TaskName 'RODOVAR CONECTA' -Confirm:$false
$projeto = Split-Path -Parent $PSScriptRoot
$npm = (Get-Command npm.cmd).Source
$cmd = "/c cd /d `"$projeto`" && set PORT=3001&& set HOST=0.0.0.0&& `"$npm`" start >> data\logs\servidor.log 2>&1"
$acao = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $cmd -WorkingDirectory $projeto
$gatilho = New-ScheduledTaskTrigger -AtLogOn
$config = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 0)
New-Item -ItemType Directory -Force -Path (Join-Path $projeto 'data\logs') | Out-Null
Register-ScheduledTask -TaskName 'RODOVAR CONECTA' -Action $acao -Trigger $gatilho -Settings $config -Description 'Servidor RODOVAR CONECTA com supervisor (reinicia sozinho).' -Force
Write-Host 'Pronto: o RODOVAR CONECTA vai iniciar sozinho ao entrar no Windows.'
