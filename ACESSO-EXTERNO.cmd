@echo off
title RODOVAR CONECTA - acesso externo (deixe esta janela aberta)
rem Abre o link publico (https://....trycloudflare.com) para o sistema na porta 3001.
rem O servidor (npm start na porta 3001) precisa estar ligado. O link muda a cada vez que esta janela e aberta.
set CF="C:\Program Files (x86)\cloudflared\cloudflared.exe"
if not exist %CF% set CF="C:\Program Files\cloudflared\cloudflared.exe"
if not exist %CF% (
  echo cloudflared nao esta instalado. Instale com: winget install --id Cloudflare.cloudflared
  pause
  exit /b 1
)
echo.
echo  Procure abaixo a linha com https://....trycloudflare.com - esse e o link para acessar de fora.
echo  Para desligar o acesso externo, feche esta janela.
echo.
%CF% tunnel --no-autoupdate --url http://localhost:3001
pause
