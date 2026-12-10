#!/usr/bin/env bash
# Aplica no Keycloak que já está rodando os tempos de sessão novos (o realm importado na instalação
# não é reimportado). Rodar uma vez no VPS, como root:   sudo bash infra/vps/sessao.sh
#
# - Inatividade da sessão: 30 min -> 2 h; duração máxima: 12 h (igual ao cookie do web).
# - Código do autenticador (aal2): pedido no login e lembrado durante a sessão (antes: a cada novo pedido).
# - Operações sensíveis continuam pedindo senha + código na hora (prompt=login, max_age=0, auth_time de 5 min na API).
# Não mexe em usuários, senhas, SMTP nem em nada fora do realm s3c do MEUCONDOMINIO.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a
dc() { docker compose --env-file .env -f docker-compose.yml "$@"; }
dc exec -T -e KCPASS="$KC_BOOTSTRAP_ADMIN_PASS" keycloak bash -c '
set -e
K=/opt/keycloak/bin/kcadm.sh
$K config credentials --server http://localhost:8080/auth --realm master --user admin --password "$KCPASS" >/dev/null
$K update realms/s3c -s ssoSessionIdleTimeout=7200 -s ssoSessionMaxLifespan=43200
cfg=$($K get authentication/flows/s3c-loa2/executions -r s3c --fields authenticationConfig --format csv --noquotes | grep -v "^$" | head -1)
[ -n "$cfg" ] || { echo "Não achei a configuração do nível aal2 (fluxo s3c-loa2)." >&2; exit 1; }
$K update "authentication/config/$cfg" -r s3c -s "config.\"loa-condition-level\"=2" -s "config.\"loa-max-age\"=43200"
echo "Configuração atual do aal2:"; $K get "authentication/config/$cfg" -r s3c --fields alias,config
'
echo "Tempos de sessão aplicados no Keycloak (realm s3c). Quem já está logado passa a valer no próximo login."
