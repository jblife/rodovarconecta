# Deploy em servidor próprio (Linux + PostgreSQL)

Guia para publicar o RODOVAR CONECTA em um servidor (VPS) com banco PostgreSQL novo.

## 1. Requisitos
- Linux (Ubuntu 22.04/24.04 ou similar). Memória: 2 GB até ~20 mil fretes; **4 GB para 100 mil fretes**; 8 GB para 200–300 mil (ver seção 10).
- Node.js 22 (`node -v`).
- PostgreSQL 14 ou superior (na mesma máquina ou gerenciado). Neon também funciona.
- nginx e um domínio apontando para o servidor (para HTTPS).

## 2. Banco de dados
```bash
sudo -u postgres psql -c "CREATE USER rodovar WITH PASSWORD 'SENHA_FORTE';"
sudo -u postgres psql -c "CREATE DATABASE rodovar OWNER rodovar;"
```
As tabelas são criadas automaticamente na primeira inicialização. Banco remoto: use `?sslmode=require` na URL.

## 3. Instalação
```bash
sudo useradd -r -m -d /opt/rodovar rodovar
sudo -u rodovar git clone <repositorio-privado> /opt/rodovar/app   # ou copie os arquivos
cd /opt/rodovar/app
sudo -u rodovar npm ci
sudo -u rodovar npm run build
sudo -u rodovar cp .env.example .env && sudo -u rodovar nano .env   # preencha
chmod 600 .env
```
Não copie para o servidor as pastas `_dados_sensiveis_fora_do_public/` e `_backup_antes_correcoes_P0/`.

Variáveis obrigatórias: `DATABASE_URL`, `SESSION_SECRET`. Fortemente recomendada: `RODOVAR_RH_ENCRYPTION_KEY`.
**Não** defina `RODOVAR_DATA_ROOT` em produção (essa variável desliga o banco).

## 4. Primeiro acesso
Na primeira inicialização com banco vazio é criado `administrador@rodovar.com.br`:
- com `RODOVAR_BOOTSTRAP_ADMIN_PASSWORD` definida, essa é a senha;
- sem ela, uma senha aleatória aparece uma única vez no log (`journalctl -u rodovar | grep "Admin inicial"`)
  e a troca é exigida no primeiro login.

Depois de entrar, cadastre os colaboradores em Administração. Cada um recebe uma senha de 1º acesso
aleatória e precisa trocá-la no primeiro login. Em seguida, remova `RODOVAR_BOOTSTRAP_ADMIN_PASSWORD` do `.env`.

Bloqueio de login: 5 senhas erradas bloqueiam por 2 minutos **aquele usuário naquele IP** (outra pessoa não consegue travar a conta de um colega). Um administrador que redefine a senha de alguém também libera os bloqueios dessa conta.

## 5. Serviço (systemd)
`/etc/systemd/system/rodovar.service`:
```ini
[Unit]
Description=RODOVAR CONECTA
After=network.target postgresql.service

[Service]
User=rodovar
WorkingDirectory=/opt/rodovar/app
EnvironmentFile=/opt/rodovar/app/.env
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```
```bash
sudo systemctl daemon-reload && sudo systemctl enable --now rodovar
sudo journalctl -u rodovar -f
```
**Rode uma única instância.** Vários módulos (pagamentos, agenda, solicitações, chats) gravam o estado
completo de uma vez; dois processos ao mesmo tempo (PM2 cluster, várias réplicas) apagariam dados um do outro.

Como funciona em instância única: na inicialização o servidor lê tudo do banco; depois disso ele mantém o
estado em memória e apenas **grava** no banco (cada registro em série, sempre a versão mais recente).
Os arquivos em `data/` são uma cópia local gravada de forma agrupada. Ao parar o serviço
(`systemctl stop/restart`), o que estiver pendente é gravado no disco e no banco antes de sair.

## 6. nginx + HTTPS
```nginx
server {
    server_name portal.seudominio.com.br;
    client_max_body_size 30m;   # uploads em base64 de até ~20 MB

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```
```bash
sudo certbot --nginx -d portal.seudominio.com.br
```
Com HTTPS ativo o cookie de sessão recebe `Secure` e o servidor envia HSTS automaticamente.
Feche a porta 3000 no firewall (`HOST=127.0.0.1` já impede acesso externo).

## 7. Backup (diário)

O portal faz backup sozinho: **Administração › Backups**.

- **Automático:** um backup completo por dia às 02:00 (horário de Brasília), guardando os últimos 14. Se o servidor ficar mais de 26 horas sem backup, ele faz um na hora.
- **Manual:** botão *Criar backup agora* (use antes de qualquer atualização).
- **O que entra:** a pasta `data/` inteira (usuários, fretes, pagamentos, comprovantes, anexos, mural, agenda, solicitações, frota, mensagens e RH criptografado). Formato `.tar.gz` padrão, com SHA-256 de cada arquivo para verificação.
- **O que não entra:** o segredo de sessão e a chave do RH (`data/rh-external/encryption.key` ou a variável `RODOVAR_RH_ENCRYPTION_KEY`). **Guarde a chave do RH num cofre de senhas**, separada dos backups — sem ela os dados de RH não podem ser lidos em outro servidor.
- **Onde ficam:** pasta `backups/` ao lado de `data/` (ou `RODOVAR_BACKUP_DIR`). Copie para fora do servidor regularmente (ex.: `rclone`/`rsync` para outro disco ou nuvem) ou use o botão *Baixar*.
- **Restaurar:** *Restaurar* → digitar RESTAURAR. O sistema cria um backup de segurança do estado atual e aplica a restauração no próximo início do servidor (`systemctl restart rodovar` ou `pm2 restart rodovar`). Os dados anteriores ficam em `data-antes-restauracao-<data>/`.
- **Em outro servidor:** instale o portal, entre como administrador, use *Importar arquivo de backup*, restaure e reinicie. Coloque a chave do RH no lugar antes de reiniciar.
- Variáveis opcionais: `RODOVAR_BACKUP_HOUR` (hora, padrão 2), `RODOVAR_BACKUP_KEEP` (padrão 14), `RODOVAR_BACKUP_DIR`, `RODOVAR_DISABLE_AUTO_BACKUP=1`.

Se usar banco Neon/PostgreSQL, mantenha também o backup do próprio banco (`pg_dump` diário).

## 8. Atualizações
```bash
cd /opt/rodovar/app && sudo -u rodovar git pull && sudo -u rodovar npm ci && sudo -u rodovar npm run build
sudo systemctl restart rodovar
```

## 9. Checklist após publicar
- [ ] `https://.../api/health` responde `ok: true` e `/api/neon/health` responde `connected: true`.
- [ ] Login do admin funciona e a troca de senha é exigida (se a senha foi gerada).
- [ ] Reiniciar o serviço (`systemctl restart rodovar`) não desloga nem perde dados.
- [ ] Sem login, `https://.../uploads/qualquer-arquivo.pdf` responde 401.
- [ ] Upload e download de comprovante, anexo de frete e documento funcionam.
- [ ] Backup do banco e da pasta `data/` agendado (cron) e testado.


## 10. Capacidade e escala (100 mil+ fretes)

Medido em 28/11/2026 com **100 mil fretes** gerados a partir dos fretes reais da simulação (1,7 GB de dados),
numa máquina de teste com 2 processadores e 3 GB de RAM, ainda em modo de desenvolvimento:

| Operação | Resultado |
|---|---|
| Iniciar o portal | 30–60 s (lê os fretes do disco) |
| Memória do processo | ~1,2–1,5 GB |
| Início (painel) | ~1–1,7 s, 91 KB |
| Fretes Ativos / Comercial / Expedição (página) | ~1,5–4 s |
| Detalhe de um frete | 10–30 ms |
| Notificações | ~0,1 s |
| Financeiro (busca e páginas) | 0,04–0,15 s |
| Mural | < 0,01 s |

**Como a estrutura foi preparada**
- Fretes ficam na memória; **histórico, anexos e comentários** de cada frete são lidos do disco só quando o frete é aberto (cache dos 3 mil mais usados — ajuste com `RODOVAR_SUBDOC_CACHE`).
- Índices por cliente e por motorista/placa evitam percorrer todos os fretes (antes, cada lista fazia bilhões de comparações).
- Pagamentos: **um arquivo por frete** (`data/payment-store/by-freight/`), regravando só o que mudou. Na primeira inicialização após a atualização, os arquivos antigos (`freights.json`, `receipts.json`, `history.json`) são convertidos e renomeados para `.migrado` (podem ser apagados depois de conferir).
- Banco: cada frete em `rodovar_fretes`; históricos e pagamentos em `rodovar_documents` (uma linha por frete). A cópia geral em `rodovar_state_store` agora tem só numeração e avisos (poucos KB).
- Envio em segundo plano: ao iniciar, o servidor confere o que existe no disco e não está no banco e envia em lotes pequenos (desligue com `RODOVAR_DISABLE_BACKFILL=1`).
- Recuperação: se o servidor iniciar **sem fretes no disco** (máquina nova), restaura fretes, históricos e pagamentos do banco automaticamente.
- Notificações: limite de 150 por pessoa (antes, 500 para a empresa toda). O recálculo de prazos financeiros roda em segundo plano, em lotes, a cada 2 minutos.
- Financeiro: sem paginação, a lista traz os fretes com pagamento em aberto e os 500 pagos mais recentes; a busca procura em todos.

**Limites e próximos passos**
- Continua valendo: **um único processo** (sem PM2 em cluster).
- Acima de ~300 mil fretes, o próximo passo é manter na memória só um índice resumido dos fretes e buscar o restante no banco (consultas paginadas com índices no PostgreSQL).
- O backup diário precisa incluir `data/freights-store/` e `data/payment-store/by-freight/` (ou confiar no banco, que agora guarda tudo por linha).
