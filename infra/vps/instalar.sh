#!/usr/bin/env bash
# Instala ou atualiza o MEU CONDOMINIO no VPS (modo demonstração para vendas).
# Uso, de dentro da pasta do repositório:  sudo bash infra/vps/instalar.sh
# Rodar de novo é seguro: mantém dados, senhas e certificados; só atualiza o sistema.
set -euo pipefail
cd "$(dirname "$0")"
VPS_DIR=$(pwd)
ENV_FILE="$VPS_DIR/.env"
DC=(docker compose --env-file "$ENV_FILE" -f "$VPS_DIR/docker-compose.yml")

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
gen() { head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c "${1:-40}"; }

command -v docker >/dev/null || { echo "Docker não encontrado. Instale com: curl -fsSL https://get.docker.com | sh"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Falta o Docker Compose v2 (plugin 'docker compose')."; exit 1; }

if [ ! -f "$ENV_FILE" ]; then
  say "Configuração inicial"
  read -rp "Domínio da plataforma [meucondominio.security3c.com.br]: " DOMINIO
  DOMINIO=${DOMINIO:-meucondominio.security3c.com.br}
  read -rp "Seu e-mail (vira o login de superadmin e recebe avisos do certificado): " ADMIN_EMAIL
  [ -n "$ADMIN_EMAIL" ] || { echo "E-mail obrigatório."; exit 1; }
  if ss -ltn 2>/dev/null | grep -qE ':(80|443)\s'; then
    MODO=proxy
    echo "As portas 80/443 já estão em uso (seus outros sites). Modo: proxy (o servidor web atual encaminha o domínio)."
  else
    MODO=direto
    echo "As portas 80/443 estão livres. Modo: direto (este pacote cuida do HTTPS sozinho)."
  fi
  PORTA_LOCAL=3100
  if [ "$MODO" = proxy ]; then SITE_ADDRESS=":80"; BIND_HTTP="127.0.0.1:$PORTA_LOCAL"; BIND_HTTPS="127.0.0.1:3143";
  else SITE_ADDRESS="$DOMINIO"; BIND_HTTP="80"; BIND_HTTPS="443"; fi
  umask 077
  cat > "$ENV_FILE" <<CONF
# Gerado por instalar.sh em $(date -Iseconds). Segredos deste servidor: não versionar, não compartilhar.
DOMINIO=$DOMINIO
ADMIN_EMAIL=$ADMIN_EMAIL
MODO=$MODO
PORTA_LOCAL=$PORTA_LOCAL
SITE_ADDRESS=$SITE_ADDRESS
BIND_HTTP=$BIND_HTTP
BIND_HTTPS=$BIND_HTTPS
PG_SUPER_PASS=$(gen)
PG_ADMIN_PASS=$(gen)
PG_APP_PASS=$(gen)
PG_PLATFORM_PASS=$(gen)
PG_KEYCLOAK_PASS=$(gen)
KC_BOOTSTRAP_ADMIN_PASS=$(gen)
KC_API_ADMIN_SECRET=$(gen)
SESSION_SECRET=$(gen 64)
CPF_HMAC_KEY=$(gen 64)
PII_ENC_KEY=$(gen 64)
CONF
fi
set -a; . "$ENV_FILE"; set +a

say "Gerando a configuração do login (Keycloak)"
docker run --rm -v "$VPS_DIR/..:/infra" -w /infra \
  -e DOMINIO -e ADMIN_EMAIL -e KC_API_ADMIN_SECRET node:22.23.0-alpine node vps/preparar.mjs

say "Construindo e subindo (a primeira vez leva de 5 a 10 minutos)"
"${DC[@]}" build setup
"${DC[@]}" up -d

say "Aguardando o sistema ficar pronto"
for i in $(seq 1 90); do
  if "${DC[@]}" ps api --format '{{.Health}}' 2>/dev/null | grep -q healthy; then break; fi
  if "${DC[@]}" ps -a setup --format '{{.State}} {{.ExitCode}}' 2>/dev/null | grep -qE 'exited [1-9]'; then
    echo "A preparação do banco falhou. Veja: ${DC[*]} logs setup"; exit 1; fi
  sleep 5
done
"${DC[@]}" ps --format 'table {{.Service}}\t{{.State}}\t{{.Health}}'

say "Pronto"
if [ "$MODO" = proxy ]; then
  cat <<TXT
Falta 1 passo: o servidor web que já atende seus sites precisa encaminhar $DOMINIO para 127.0.0.1:$PORTA_LOCAL
com HTTPS. Os exemplos para Nginx e Caddy estão em infra/vps/README.md (seção "Ligar ao servidor web").
TXT
fi
cat <<TXT
Endereço: https://$DOMINIO
Logins e senhas: $VPS_DIR/gerado/credenciais.txt  (leia com: sudo cat $VPS_DIR/gerado/credenciais.txt)
TXT
