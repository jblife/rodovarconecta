#!/usr/bin/env bash
# =============================================================================
# RODOVAR CONECTA — instalação automática em servidor Linux (Ubuntu 22.04/24.04)
# com banco PostgreSQL próprio (sem Neon).
#
# Uso (dentro da pasta descompactada do sistema):
#   sudo bash deploy/instalar-ubuntu.sh                       # sistema novo, banco vazio
#   sudo bash deploy/instalar-ubuntu.sh dados-rodovar.tar.gz  # traz os dados do sistema atual
#
# Opcional: DOMINIO=portal.suaempresa.com.br sudo -E bash deploy/instalar-ubuntu.sh ...
# O que faz:
#   1. Instala Node.js 22, PostgreSQL, nginx e utilitários
#   2. Cria o usuário de sistema "rodovar" e copia o portal para /opt/rodovar/app
#   3. Cria o banco "rodovar" com senha forte gerada na hora
#   4. Gera o .env (DATABASE_URL, SESSION_SECRET, chave do RH) — guardado em /opt/rodovar/CREDENCIAIS.txt
#   5. (Opcional) Restaura a pasta data/ do sistema atual; na 1ª inicialização tudo vai para o PostgreSQL
#   6. Instala dependências, gera o build, cria o serviço (reinicia sozinho) e configura o nginx
# =============================================================================
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Execute como administrador: sudo bash deploy/instalar-ubuntu.sh" >&2
  exit 1
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_ARCHIVE="${1:-}"
BASE_DIR=/opt/rodovar
APP_DIR="$BASE_DIR/app"
DB_NAME=rodovar
DB_USER=rodovar
DOMINIO="${DOMINIO:-}"

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

if [[ -n "$DATA_ARCHIVE" && ! -f "$DATA_ARCHIVE" ]]; then
  echo "Arquivo de dados não encontrado: $DATA_ARCHIVE" >&2
  exit 1
fi
[[ -n "$DATA_ARCHIVE" ]] && DATA_ARCHIVE="$(cd "$(dirname "$DATA_ARCHIVE")" && pwd)/$(basename "$DATA_ARCHIVE")"

say "1/7 Instalando pacotes do sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl gnupg rsync openssl postgresql postgresql-contrib nginx
if ! command -v node >/dev/null || [[ "$(node -v | sed 's/v\([0-9]*\).*/\1/')" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "Node $(node -v) · npm $(npm -v) · $(psql --version)"

say "2/7 Criando usuário e copiando o portal para $APP_DIR"
id rodovar >/dev/null 2>&1 || useradd -r -m -d "$BASE_DIR" -s /usr/sbin/nologin rodovar
mkdir -p "$APP_DIR"
# Nunca apagar no servidor: dados, backups, arquivos enviados pelos usuários (public/uploads) e o .env
rsync -a --delete \
  --exclude node_modules --exclude .git --exclude /data --exclude '/data-*' --exclude /backups \
  --exclude /public/uploads --exclude '_backup*' --exclude '_dados_sensiveis*' --exclude .env \
  --exclude /data-demo --exclude /demonstracao --exclude /.claude --exclude /graphify-out --exclude /dist \
  "$SRC_DIR"/ "$APP_DIR"/
mkdir -p "$APP_DIR/public/uploads"

say "3/7 Restaurando dados do sistema atual (se informado)"
RH_KEY_HEX=""
if [[ -n "$DATA_ARCHIVE" ]]; then
  if [[ -d "$APP_DIR/data" ]]; then mv "$APP_DIR/data" "$APP_DIR/data-anterior-$(date +%Y%m%d-%H%M%S)"; fi
  tar -xzf "$DATA_ARCHIVE" -C "$APP_DIR"
  [[ -d "$APP_DIR/data" ]] || { echo "O arquivo não contém a pasta data/." >&2; exit 1; }
  # Fotos e arquivos enviados pelos usuários vêm junto no pacote (public/uploads)
  if [[ -d "$APP_DIR/public/uploads" ]]; then echo "Arquivos enviados (public/uploads) restaurados."; fi
  # Mantém a mesma chave do RH do sistema atual (sem ela os dados de RH não abrem)
  if [[ -f "$APP_DIR/data/rh-external/encryption.key" ]]; then
    RH_KEY_HEX="$(od -An -tx1 -v "$APP_DIR/data/rh-external/encryption.key" | tr -d ' \n')"
  fi
  rm -f "$APP_DIR/data/.session-secret"
  # Nunca deixar no servidor listas de senhas iniciais em texto nem cópias .bak
  rm -f "$APP_DIR"/data/senhas-iniciais-*.json "$APP_DIR"/data/*.bak
  echo "Dados restaurados em $APP_DIR/data"
else
  echo "Sem arquivo de dados: o portal começa vazio (administrador inicial criado na 1ª inicialização)."
fi
[[ ${#RH_KEY_HEX} -eq 64 ]] || RH_KEY_HEX="$(openssl rand -hex 32)"

say "4/7 Criando banco PostgreSQL ($DB_NAME)"
systemctl enable --now postgresql
CRED_FILE="$BASE_DIR/CREDENCIAIS.txt"
if [[ -f "$APP_DIR/.env" ]] && grep -q '^DATABASE_URL=' "$APP_DIR/.env"; then
  echo ".env já existe: mantendo as credenciais atuais."
else
  DB_PASS="$(openssl rand -base64 33 | tr -dc 'A-Za-z0-9' | head -c 32)"
  ADMIN_PASS="Rdv-$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 14)"
  SESSION_SECRET="$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 64)"
  sudo -u postgres psql -v ON_ERROR_STOP=1 >/dev/null <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS';
  ELSE
    ALTER ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASS';
  END IF;
END \$\$;
SQL
  sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 \
    || sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"

  say "5/7 Gerando .env"
  cat > "$APP_DIR/.env" <<ENV
# Gerado por deploy/instalar-ubuntu.sh em $(date -Iseconds)
DATABASE_URL="postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME"
RODOVAR_DB_DRIVER="pg"
SESSION_SECRET="$SESSION_SECRET"
RODOVAR_RH_ENCRYPTION_KEY="$RH_KEY_HEX"
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
TRUST_PROXY="loopback"
${DOMINIO:+RODOVAR_PUBLIC_URL="https://$DOMINIO"}
RODOVAR_BOOTSTRAP_ADMIN_PASSWORD="$ADMIN_PASS"
FREIGHT_DB_DRIVER="json-sharded"
FREIGHT_DB_SHARD_BUCKETS="256"
ENV
  umask 077
  cat > "$CRED_FILE" <<CRED
RODOVAR CONECTA — credenciais geradas em $(date '+%d/%m/%Y %H:%M')
GUARDE EM UM COFRE DE SENHAS E APAGUE ESTE ARQUIVO DEPOIS.

Banco PostgreSQL:   $DB_NAME  (usuário $DB_USER)
Senha do banco:     $DB_PASS
Chave do RH (hex):  $RH_KEY_HEX
Admin inicial:      administrador@rodovar.com.br / $ADMIN_PASS
  (vale só se o banco estiver vazio e sem dados restaurados; com dados restaurados
   continuam valendo as senhas do sistema atual)
CRED
  chmod 600 "$CRED_FILE"
fi
# Domínio informado numa atualização: grava o endereço https usado nos links do GPS do motorista
if [[ -n "$DOMINIO" ]] && ! grep -q '^RODOVAR_PUBLIC_URL=' "$APP_DIR/.env"; then
  echo "RODOVAR_PUBLIC_URL=\"https://$DOMINIO\"" >> "$APP_DIR/.env"
fi
chmod 600 "$APP_DIR/.env"
chown -R rodovar:rodovar "$BASE_DIR"

say "6/7 Instalando dependências e gerando o build (pode levar alguns minutos)"
cd "$APP_DIR"
sudo -u rodovar npm ci --no-audit --no-fund
# Sempre gera o build da versão copiada (evita telas antigas depois de atualizar)
sudo -u rodovar npm run build
[[ -f "$APP_DIR/dist/index.html" ]] || { echo "O build não gerou dist/index.html. Veja as mensagens acima." >&2; exit 1; }

say "7/7 Serviço do sistema e nginx"
install -m 644 "$APP_DIR/deploy/rodovar.service" /etc/systemd/system/rodovar.service
systemctl daemon-reload
systemctl enable rodovar
systemctl restart rodovar

sed "s/__DOMINIO__/${DOMINIO:-_}/" "$APP_DIR/deploy/nginx-rodovar.conf" > /etc/nginx/sites-available/rodovar
ln -sf /etc/nginx/sites-available/rodovar /etc/nginx/sites-enabled/rodovar
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "Aguardando o portal iniciar..."
for i in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then break; fi
  sleep 2
done
if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
  IP="$(hostname -I | awk '{print $1}')"
  say "Pronto! RODOVAR CONECTA no ar"
  echo "  Endereço:     http://${DOMINIO:-$IP}"
  echo "  Banco:        $(curl -fsS http://127.0.0.1:3000/api/neon/health 2>/dev/null || echo 'ver logs')"
  echo "  Credenciais:  $CRED_FILE (somente root)"
  echo "  Logs:         journalctl -u rodovar -f"
  [[ -n "$DOMINIO" ]] && echo "  HTTPS:        sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d $DOMINIO"
  echo "  Depois do 1º acesso, apague RODOVAR_BOOTSTRAP_ADMIN_PASSWORD do .env e rode: sudo systemctl restart rodovar"
else
  echo "O portal não respondeu. Veja os logs: journalctl -u rodovar -n 100" >&2
  exit 1
fi
