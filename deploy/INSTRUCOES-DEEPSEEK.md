# RODOVAR CONECTA — Instruções de instalação para o agente (DeepSeek)

Você vai **instalar** o RODOVAR CONECTA em um servidor Linux novo. O sistema já está pronto e testado.

## REGRAS (obrigatórias)

1. **Não altere nenhum arquivo do sistema.** Nada de editar código, `package.json`, scripts, `deploy/*`, nginx ou serviço além do que está escrito aqui. Não rode `npm audit fix`, `npm update`, `npm install <pacote>`, formatadores ou "melhorias".
2. Execute **só** os comandos deste guia, **na ordem**. Cada passo tem um "Resultado esperado".
3. Se um passo der resultado diferente do esperado: **pare**, não tente consertar o código, e devolva ao dono do sistema a saída completa do comando e as últimas 100 linhas do log (`journalctl -u rodovar -n 100 --no-pager`).
4. O arquivo de dados (`RODOVAR-CONECTA-dados-*.tar.gz`) é **sigiloso** (usuários, senhas criptografadas, dados de clientes e funcionários). Não copie para outro lugar, não mostre o conteúdo, não envie para fora do servidor.
5. Nunca mostre o conteúdo de `/opt/rodovar/app/.env` nem de `/opt/rodovar/CREDENCIAIS.txt` em conversas ou relatórios. Só informe que existem.
6. Rode **uma única instância** do portal. Não use PM2 em cluster, Docker com réplicas nem vários processos.

## O que você recebe do dono do sistema

| Item | Exemplo |
|---|---|
| Acesso ao servidor (SSH com `sudo`) | Ubuntu 22.04 ou 24.04, 2 GB de RAM ou mais (4 GB recomendado) |
| Pacote de dados (sigiloso) | `RODOVAR-CONECTA-dados-AAAAMMDD-HHMM.tar.gz` + o código SHA-256 dele |
| Domínio (recomendado) | ex.: `portal.rodovar.com.br`, já apontando (DNS tipo A) para o IP do servidor |

> **Por que o domínio importa:** o GPS do motorista só funciona em endereço com cadeado (**https**). Sem domínio o portal funciona pelo IP, mas o link de GPS do motorista não.

---

## Passo 0 — Conferir o servidor

```bash
lsb_release -ds; nproc; free -h | head -2; df -h / | tail -1; sudo -n true && echo SUDO_OK
```
**Resultado esperado:** Ubuntu 22.04/24.04, `SUDO_OK`, pelo menos 2 GB de memória e 10 GB livres no disco.

Se o domínio foi informado, confira se aponta para este servidor:
```bash
DOMINIO=portal.rodovar.com.br   # troque pelo domínio recebido
getent hosts "$DOMINIO"; curl -fsS https://api.ipify.org; echo
```
**Resultado esperado:** o IP mostrado nas duas linhas é o mesmo.

## Passo 1 — Baixar o sistema

```bash
sudo apt-get update -y && sudo apt-get install -y git
cd ~ && rm -rf rodovar-instalacao
git clone --depth 1 --branch visual/painel-tv-cena-premium https://github.com/jblife/rodovarconecta.git rodovar-instalacao
cd rodovar-instalacao && git log --oneline -1
```
**Resultado esperado:** uma linha com o código da versão (ex.: `a1b2c3d ...`). Informe esse código no relatório final.
> Se o dono do sistema informar outra versão (por exemplo a branch `main` ou um código de versão), use `--branch` com o nome informado.

## Passo 2 — Enviar e conferir o pacote de dados

O dono do sistema envia o arquivo para `~/` no servidor (por `scp` ou WinSCP). Depois:
```bash
cd ~ && ls -lh RODOVAR-CONECTA-dados-*.tar.gz && sha256sum RODOVAR-CONECTA-dados-*.tar.gz
tar -tzf RODOVAR-CONECTA-dados-*.tar.gz | grep -c '^data/'
```
**Resultado esperado:** o SHA-256 é **idêntico** ao informado pelo dono do sistema e a contagem é maior que 50.
Se o SHA-256 for diferente: **pare** (arquivo corrompido ou errado).

## Passo 3 — Instalar (automático)

Com domínio:
```bash
cd ~/rodovar-instalacao
sudo DOMINIO=portal.rodovar.com.br bash deploy/instalar-ubuntu.sh ~/RODOVAR-CONECTA-dados-*.tar.gz
```
Sem domínio (só pelo IP):
```bash
cd ~/rodovar-instalacao
sudo bash deploy/instalar-ubuntu.sh ~/RODOVAR-CONECTA-dados-*.tar.gz
```
O instalador faz tudo sozinho: Node.js 22, PostgreSQL, banco `rodovar` com senha forte, arquivo `.env`,
restauração dos dados, `npm ci`, build, serviço `rodovar` (reinicia sozinho) e nginx.
Leva de 5 a 15 minutos.

**Resultado esperado (final da saída):**
```
==> Pronto! RODOVAR CONECTA no ar
  Endereço:     http://...
  Banco:        {...}
```

## Passo 4 — HTTPS (só com domínio)

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d portal.rodovar.com.br --redirect --agree-tos -m EMAIL_INFORMADO_PELO_DONO --no-eff-email
```
Use o e-mail que o dono do sistema informar (não invente um).
**Resultado esperado:** `Successfully deployed certificate`.

## Passo 5 — Conferências (todas precisam passar)

```bash
curl -fsS http://127.0.0.1:3000/api/health; echo
curl -fsS http://127.0.0.1:3000/api/neon/health; echo
systemctl is-active rodovar nginx postgresql
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/assets/rodovinho/rodovinho.webp
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/uploads/teste-inexistente.pdf
sudo -u postgres psql -d rodovar -tAc "select count(*) from information_schema.tables where table_schema='public'"
journalctl -u rodovar -n 200 --no-pager | grep -iE "error|erro|fatal" | grep -viE "notice|0 erro" | tail -20
```
| Comando | Resultado esperado |
|---|---|
| `/api/health` | contém `"ok":true` |
| `/api/neon/health` | contém `"connected":true` |
| `is-active` | três linhas `active` |
| `/` | `200` |
| `rodovinho.webp` | `200` |
| `/uploads/...` sem login | `401` ou `404` (nunca `200`) |
| tabelas no banco | número maior que `0` |
| erros no log | nenhuma linha (ou apenas avisos) |

Com domínio, confira também de fora: `curl -s -o /dev/null -w "%{http_code}\n" https://portal.rodovar.com.br/api/health` → `200`.

Teste de reinício (os dados precisam continuar lá):
```bash
sudo systemctl restart rodovar && sleep 20 && curl -fsS http://127.0.0.1:3000/api/health; echo
```

## Passo 6 — Backup diário do banco

```bash
sudo mkdir -p /opt/rodovar/backups-banco && sudo chown postgres /opt/rodovar/backups-banco
echo '30 3 * * * postgres pg_dump rodovar | gzip > /opt/rodovar/backups-banco/rodovar-$(date +\%F).sql.gz && find /opt/rodovar/backups-banco -name "*.sql.gz" -mtime +14 -delete' | sudo tee /etc/cron.d/rodovar-backup-banco
sudo chmod 644 /etc/cron.d/rodovar-backup-banco
```
O portal também faz um backup completo diário sozinho (Administração › Backups).

## Passo 7 — Limpeza e relatório

```bash
rm -f ~/RODOVAR-CONECTA-dados-*.tar.gz
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw --force enable && sudo ufw status
```
Devolva ao dono do sistema **apenas**:
- o código da versão (Passo 1);
- o endereço de acesso (`https://dominio` ou `http://IP`);
- a tabela do Passo 5 preenchida;
- o aviso: "As credenciais geradas estão em `/opt/rodovar/CREDENCIAIS.txt` (somente root). Copie para um cofre de senhas e apague o arquivo."

**Não** copie senhas, `.env` nem `CREDENCIAIS.txt` para o relatório.

---

## Problemas comuns (sem alterar código)

| Sintoma | O que fazer |
|---|---|
| `npm ci` falhou por rede | rode de novo o Passo 3 (o instalador pode ser repetido; mantém `.env`, banco e dados) |
| Portal não respondeu no fim do Passo 3 | `journalctl -u rodovar -n 100 --no-pager` e devolva ao dono do sistema |
| `/api/neon/health` sem `connected:true` | `systemctl status postgresql` e devolva a saída ao dono do sistema |
| certbot falhou | confira o DNS do domínio (Passo 0). Não mude o nginx à mão |
| Porta 80 ocupada | outro serviço já usa a porta: informe o dono do sistema, não pare serviços de terceiros |

## Atualizar para uma versão nova (futuro)

```bash
cd ~/rodovar-instalacao && git fetch --depth 1 origin NOME_DA_VERSAO && git checkout -f FETCH_HEAD
sudo bash deploy/instalar-ubuntu.sh
```
Sem o arquivo de dados: o instalador mantém o `.env`, o banco, `data/` e as fotos enviadas (`public/uploads`).
Antes de atualizar, crie um backup em Administração › Backups › *Criar backup agora*.
