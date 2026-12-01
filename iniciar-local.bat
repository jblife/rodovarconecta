@echo off
rem Inicia o RODOVAR CONECTA em modo de desenvolvimento: http://localhost:3000
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias pela primeira vez...
  call npm install
)
call npm run dev
pause
