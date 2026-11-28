-- M01 (identidade e tenancy) + M14 (auditoria com cadeia de hash).
-- Invariante: toda tabela de negócio tem tenant_id NOT NULL e RLS habilitada.

CREATE SCHEMA IF NOT EXISTS app;
CREATE SCHEMA IF NOT EXISTS audit;

-- Contexto da requisição, definido pela API com SET LOCAL dentro da transação.
CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE TABLE app.tenants (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  segment          text NOT NULL CHECK (segment IN ('condominium', 'business')),
  subtype          text NOT NULL,
  legal_name       text NOT NULL,
  cnpj             char(14) NOT NULL UNIQUE,
  status           text NOT NULL DEFAULT 'provisioning'
                     CHECK (status IN ('provisioning', 'trial', 'active', 'suspended', 'cancelled')),
  contracted_units integer NOT NULL CHECK (contracted_units > 0),
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Identidade global: uma pessoa pode pertencer a vários tenants.
CREATE TABLE app.users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idp_subject   text NOT NULL UNIQUE,          -- "sub" do Keycloak
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  cpf_hash      text UNIQUE,                   -- HMAC; CPF em claro nunca é guardado aqui
  display_name  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.memberships (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  user_id     uuid NOT NULL REFERENCES app.users(id),
  roles       text[] NOT NULL CHECK (cardinality(roles) > 0),
  unit_ids    uuid[] NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'invited'
                CHECK (status IN ('invited', 'active', 'suspended', 'revoked', 'expired')),
  valid_from  timestamptz NOT NULL DEFAULT now(),
  valid_to    timestamptz,
  version     integer NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE app.invitations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES app.tenants(id),
  unit_id      uuid,
  role         text NOT NULL,
  email        text NOT NULL CHECK (email = lower(email)),
  token_hash   text NOT NULL UNIQUE,           -- SHA-256 do token; nunca o token em claro
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  invited_by   uuid NOT NULL REFERENCES app.users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------- RLS ----------
ALTER TABLE app.tenants     ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.users       ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.invitations ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.tenants
  USING (id = app.current_tenant_id());

CREATE POLICY tenant_isolation ON app.memberships
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_isolation ON app.invitations
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

-- Usuário vê a si mesmo e quem tem vínculo no tenant ativo.
-- A subconsulta em memberships já é filtrada pela RLS de memberships (tenant ativo).
CREATE POLICY self_or_same_tenant ON app.users
  USING (
    id = app.current_user_id()
    OR EXISTS (SELECT 1 FROM app.memberships m WHERE m.user_id = app.users.id)
  );

-- Resolução de identidade no login: única leitura entre tenants permitida à API,
-- restrita aos vínculos ATIVOS do próprio usuário (para o seletor de condomínio).
CREATE OR REPLACE FUNCTION app.resolve_identity(p_idp_subject text)
RETURNS TABLE (user_id uuid, tenant_id uuid, tenant_name text, roles text[], unit_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT u.id, m.tenant_id, t.legal_name, m.roles, m.unit_ids
  FROM app.users u
  JOIN app.memberships m ON m.user_id = u.id
  JOIN app.tenants t ON t.id = m.tenant_id
  WHERE u.idp_subject = p_idp_subject
    AND m.status = 'active'
    AND (m.valid_to IS NULL OR m.valid_to > now())
    AND t.status IN ('trial', 'active', 'suspended')
$$;
REVOKE ALL ON FUNCTION app.resolve_identity(text) FROM PUBLIC;

GRANT USAGE ON SCHEMA app TO s3c_app, s3c_platform;
GRANT EXECUTE ON FUNCTION app.resolve_identity(text) TO s3c_app;
GRANT SELECT, INSERT, UPDATE ON app.tenants, app.users, app.memberships, app.invitations TO s3c_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA app TO s3c_platform;
GRANT EXECUTE ON FUNCTION app.current_tenant_id(), app.current_user_id() TO s3c_app, s3c_platform;

-- ---------- Auditoria (exclusiva do superadmin) ----------
CREATE TABLE audit.audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chain         text NOT NULL,                -- 'global' ou 'tenant:<uuid>'
  seq           bigint NOT NULL,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  tenant_id     uuid,
  payload_text  text NOT NULL,                -- JSON canônico exato que entrou no hash
  payload       jsonb NOT NULL,
  prev_hash     char(64) NOT NULL,
  hash          char(64) NOT NULL UNIQUE,
  UNIQUE (chain, seq)
);
CREATE INDEX audit_log_tenant_time ON audit.audit_log (tenant_id, occurred_at DESC);

-- Único caminho de escrita: calcula seq e hash atomicamente, serializando por cadeia.
-- A aplicação envia o JSON canônico; não precisa (nem pode) ler a auditoria.
CREATE OR REPLACE FUNCTION audit.append(p_chain text, p_tenant_id uuid, p_payload_text text)
RETURNS char(64)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = audit, pg_temp AS $$
DECLARE
  v_prev char(64);
  v_seq  bigint;
  v_hash char(64);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit:' || p_chain));
  SELECT hash, seq INTO v_prev, v_seq FROM audit.audit_log
    WHERE chain = p_chain ORDER BY seq DESC LIMIT 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_seq  := coalesce(v_seq, 0) + 1;
  v_hash := encode(sha256(convert_to(v_prev || p_payload_text, 'UTF8')), 'hex');
  INSERT INTO audit.audit_log (chain, seq, tenant_id, payload_text, payload, prev_hash, hash)
    VALUES (p_chain, v_seq, p_tenant_id, p_payload_text, p_payload_text::jsonb, v_prev, v_hash);
  RETURN v_hash;
END $$;

REVOKE ALL ON SCHEMA audit FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA audit FROM PUBLIC;
REVOKE ALL ON FUNCTION audit.append(text, uuid, text) FROM PUBLIC;
GRANT USAGE ON SCHEMA audit TO s3c_app, s3c_platform;
GRANT EXECUTE ON FUNCTION audit.append(text, uuid, text) TO s3c_app, s3c_platform;
-- Leitura da auditoria: somente o serviço do superadmin. Ninguém tem UPDATE/DELETE.
GRANT SELECT ON audit.audit_log TO s3c_platform;
