# Instalar o RODOVAR CONECTA em um servidor (PostgreSQL próprio)

> **Instalação feita por um agente (DeepSeek ou outro):** siga `deploy/INSTRUCOES-DEEPSEEK.md` (passo a passo com conferências, sem alterar código).
> **Pacote de dados:** nesta máquina, rode `powershell -ExecutionPolicy Bypass -File deploy\windows\empacotar-dados.ps1` (gera o `.tar.gz` com `data/` e as fotos enviadas, sem listas de senhas).

Este pacote traz o portal completo, já com o build pronto, e um instalador automático
para servidor Linux com banco **PostgreSQL** (não depende do Neon).

## O que você recebe

| Arquivo | O que é |
|---|---|
| `RODOVAR-CONECTA-sistema-*.zip` | Código + build + instalador (pode ir para qualquer servidor) |
| `RODOVAR-CONECTA-dados-*.tar.gz` | **Dados atuais** (usuários, fretes, pagamentos, anexos, mural…). **Sigiloso**: só envie para o servidor da empresa |

## Servidor recomendado

- Ubuntu 22.04 ou 24.04 (VPS ou máquina própria), 2 GB de RAM ou mais (4 GB acima de 100 mil fretes)
- Acesso de administrador (`sudo`)
- Opcional: um domínio (ex.: `portal.rodovar.com.br`) apontando para o IP do servidor, para ter HTTPS

## Instalação em 3 passos

1. Envie os dois arquivos para o servidor (WinSCP, FileZilla ou `scp`).
2. No servidor:
   ```bash
   sudo apt install -y unzip
   unzip RODOVAR-CONECTA-sistema-*.zip -d rodovar
   cd rodovar
   sudo bash deploy/instalar-ubuntu.sh ../RODOVAR-CONECTA-dados-*.tar.gz
   ```
   Sem dados (sistema começando do zero): `sudo bash deploy/instalar-ubuntu.sh`
   Com domínio: `DOMINIO=portal.rodovar.com.br sudo -E bash deploy/instalar-ubuntu.sh ../RODOVAR-CONECTA-dados-*.tar.gz`
3. Ao final aparece o endereço do portal. As senhas geradas (banco, chave do RH e admin inicial)
   ficam em `/opt/rodovar/CREDENCIAIS.txt`. **Copie para um cofre de senhas e apague o arquivo.**

O instalador cuida de tudo: Node.js 22, PostgreSQL, banco `rodovar` com senha forte, `.env`,
serviço que reinicia sozinho (`rodovar.service`) e nginx na porta 80.

Na primeira inicialização o portal cria as tabelas no PostgreSQL e **envia para o banco**
os dados restaurados (usuários, fretes, pagamentos, históricos). Todos continuam entrando
com as mesmas senhas de hoje.

## HTTPS (com domínio)

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d portal.rodovar.com.br
```

## Conferir

```bash
curl http://127.0.0.1:3000/api/health          # {"ok":true,...}
curl http://127.0.0.1:3000/api/neon/health     # "connected": true  → PostgreSQL ligado
journalctl -u rodovar -f                       # logs ao vivo
sudo systemctl restart rodovar                 # reiniciar
```

## Backup

- O portal faz backup automático diário (Administração › Backups), guardando os últimos 14.
- Faça também o backup do banco todo dia:
  ```bash
  sudo -u postgres pg_dump rodovar | gzip > /opt/rodovar/backup-banco-$(date +%F).sql.gz
  ```
- Guarde a **chave do RH** (`RODOVAR_RH_ENCRYPTION_KEY` do `.env`) separada dos backups.

## Atualizar a versão

```bash
cd ~/rodovar-nova-versao   # pasta do zip novo descompactado
sudo bash deploy/instalar-ubuntu.sh
```
O instalador mantém o `.env`, o banco e a pasta `data/` existentes.

## Servidor Windows (alternativa)

1. Instale Node.js 22 (nodejs.org) e PostgreSQL 16 (postgresql.org, anote a senha do usuário `postgres`).
2. No pgAdmin ou `psql`: `CREATE USER rodovar WITH PASSWORD 'SENHA_FORTE'; CREATE DATABASE rodovar OWNER rodovar;`
3. Descompacte o sistema, copie `.env.example` para `.env` e preencha `DATABASE_URL`,
   `SESSION_SECRET` (64 caracteres aleatórios) e `RODOVAR_RH_ENCRYPTION_KEY`.
4. Para trazer os dados: descompacte o arquivo de dados dentro da pasta do sistema (cria `data\`).
5. `npm ci` e depois `npm start`. Para iniciar sozinho com o Windows, use `deploy\windows\iniciar-servidor.ps1`.

## Regras importantes

- Rode **uma única instância** do portal (sem cluster/várias réplicas).
- Não defina `RODOVAR_DATA_ROOT` em produção (desliga o banco).
- O arquivo de dados contém informações pessoais e senhas criptografadas: trate como sigiloso.
