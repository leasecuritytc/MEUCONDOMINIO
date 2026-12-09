-- Cartão de cadastro, etapa 2: link de cadastro dos moradores.
-- O superadmin libera o recurso no condomínio (app.tenants.resident_signup_enabled_at).
-- Síndico ou administração gera links (geral ou por bloco). O banco guarda só o hash SHA-256 do token.
-- O morador envia unidade, pessoas e veículos; o cadastro fica pendente até a aprovação, que cria
-- pessoas, vínculos e veículos. Nada é apagado: link revogado e cadastro recusado ficam com data e motivo.

ALTER TABLE app.tenants ADD COLUMN resident_signup_enabled_at timestamptz;

CREATE TABLE app.resident_links (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  token_hash    text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  label         text NOT NULL CHECK (length(label) BETWEEN 2 AND 80),
  structure_id  uuid,
  created_by    uuid REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  ended_at      timestamptz,
  end_reason    text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, structure_id) REFERENCES app.structures (tenant_id, id),
  CHECK (expires_at > created_at),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);
CREATE INDEX resident_links_tenant ON app.resident_links (tenant_id, created_at DESC);

CREATE TABLE app.resident_registrations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES app.tenants(id),
  link_id          uuid NOT NULL,
  unit_id          uuid NOT NULL,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  data             jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  privacy_version  text NOT NULL,
  submitted_at     timestamptz NOT NULL DEFAULT now(),
  submit_ip        text,
  submit_ua        text,
  reviewed_by      uuid REFERENCES app.users(id),
  reviewed_at      timestamptz,
  review_note      text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, link_id) REFERENCES app.resident_links (tenant_id, id),
  FOREIGN KEY (tenant_id, unit_id) REFERENCES app.units (tenant_id, id),
  CHECK ((status = 'pending') = (reviewed_at IS NULL)),
  CHECK (status <> 'rejected' OR review_note IS NOT NULL)
);
CREATE INDEX resident_registrations_queue ON app.resident_registrations (tenant_id, status, submitted_at DESC);
CREATE INDEX resident_registrations_unit ON app.resident_registrations (tenant_id, unit_id) WHERE status = 'pending';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['resident_links','resident_registrations'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
END $$;

-- Acesso público: o token (hash) leva ao condomínio. Só devolve o necessário para abrir o contexto do condomínio;
-- validade e revogação são conferidas aqui para o link vencido não abrir nada.
CREATE OR REPLACE FUNCTION app.resident_link_by_token(p_token_hash text)
RETURNS TABLE (link_id uuid, tenant_id uuid, tenant_name text, label text, structure_id uuid, expires_at timestamptz, usable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT l.id, l.tenant_id, coalesce(t.trade_name, t.legal_name), l.label, l.structure_id, l.expires_at,
         (l.ended_at IS NULL AND l.expires_at > now() AND t.resident_signup_enabled_at IS NOT NULL) AS usable
    FROM app.resident_links l
    JOIN app.tenants t ON t.id = l.tenant_id
   WHERE l.token_hash = p_token_hash
$$;
REVOKE ALL ON FUNCTION app.resident_link_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.resident_link_by_token(text) TO s3c_app;
