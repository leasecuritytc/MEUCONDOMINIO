#!/bin/sh
# Roda uma única vez, quando o volume do Postgres é criado. Troca as senhas de desenvolvimento do roles.sql
# pelas geradas no .env e cria o banco do Keycloak.
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -d s3c -f /s3c/roles.sql
psql -v ON_ERROR_STOP=1 -U postgres -d s3c <<SQL
ALTER ROLE s3c_admin    PASSWORD '${PG_ADMIN_PASS}';
ALTER ROLE s3c_app      PASSWORD '${PG_APP_PASS}';
ALTER ROLE s3c_platform PASSWORD '${PG_PLATFORM_PASS}';
ALTER DATABASE s3c OWNER TO s3c_admin;
CREATE ROLE keycloak LOGIN PASSWORD '${PG_KEYCLOAK_PASS}';
CREATE DATABASE keycloak OWNER keycloak;
SQL
