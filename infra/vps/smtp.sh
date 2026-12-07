#!/usr/bin/env bash
# Liga o envio de e-mail do Keycloak ("Esqueci a senha", convites e verificação). Rodar uma vez, e de novo se trocar o SMTP.
# Uso:  SMTP_HOST=smtp.exemplo.com SMTP_PORT=587 SMTP_USER=... SMTP_PASS=... SMTP_FROM=nao-responda@security3c.com.br \
#         bash infra/vps/smtp.sh [destino-do-teste@exemplo.com]
# Porta 465 usa SSL; 587 usa STARTTLS. Os dados vão direto ao Keycloak e não são gravados em arquivo.
set -euo pipefail
cd "$(dirname "$0")"
for v in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_FROM; do [ -n "${!v:-}" ] || { echo "Faltou $v." >&2; exit 1; }; done
set -a; . ./.env; set +a
ssl=false; starttls=true
[ "$SMTP_PORT" = "465" ] && { ssl=true; starttls=false; }
dc() { docker compose --env-file .env -f docker-compose.yml "$@"; }
dc exec -T -e SMTP_HOST -e SMTP_PORT -e SMTP_USER -e SMTP_PASS -e SMTP_FROM -e SSL="$ssl" -e TLS="$starttls" -e KCPASS="$KC_BOOTSTRAP_ADMIN_PASS" keycloak bash -c '
K=/opt/keycloak/bin/kcadm.sh
$K config credentials --server http://localhost:8080/auth --realm master --user admin --password "$KCPASS" >/dev/null
$K update realms/s3c -s resetPasswordAllowed=true \
  -s smtpServer.host="$SMTP_HOST" -s smtpServer.port="$SMTP_PORT" -s smtpServer.from="$SMTP_FROM" \
  -s smtpServer.fromDisplayName=MEUCONDOMINIO -s smtpServer.auth=true -s smtpServer.user="$SMTP_USER" \
  -s smtpServer.password="$SMTP_PASS" -s smtpServer.ssl="$SSL" -s smtpServer.starttls="$TLS"
'
echo "SMTP gravado no Keycloak (realm s3c)."
if [ -n "${1:-}" ]; then
  echo "Teste: no login, clique em \"Esqueci minha senha\" com $1 e confira a caixa de entrada (e o spam)."
fi
