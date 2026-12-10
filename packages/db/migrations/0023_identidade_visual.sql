-- 0023 — Identidade visual por condomínio (ADR-0024): logo e três cores.
-- Leitura para o condomínio (s3c_app, sob RLS). Gravação só pelo superadmin único, pela conexão da
-- plataforma (s3c_platform): o papel da aplicação não tem INSERT nem UPDATE nesta tabela.
-- Sem linha = identidade padrão da SECURITY3C. Restaurar o padrão é UPDATE auditado (sem DELETE).

CREATE TABLE app.tenant_branding (
  tenant_id       uuid PRIMARY KEY REFERENCES app.tenants(id),
  primary_color   text NOT NULL CHECK (primary_color ~ '^#[0-9A-F]{6}$'),
  secondary_color text NOT NULL CHECK (secondary_color ~ '^#[0-9A-F]{6}$'),
  accent_color    text NOT NULL CHECK (accent_color ~ '^#[0-9A-F]{6}$'),
  -- Logo guardado no próprio banco (pequeno, até 512 KB), com o tipo conferido pelos bytes na API.
  logo_mime       text CHECK (logo_mime IN ('image/png','image/webp','image/svg+xml')),
  logo_bytes      bytea CHECK (logo_bytes IS NULL OR octet_length(logo_bytes) BETWEEN 1 AND 524288),
  logo_sha256     text CHECK (logo_sha256 ~ '^[0-9a-f]{64}$'),
  logo_alt        text CHECK (length(logo_alt) BETWEEN 3 AND 120),
  is_default      boolean NOT NULL DEFAULT false,
  version         integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by      uuid REFERENCES app.users(id),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((logo_mime IS NULL) = (logo_bytes IS NULL)),
  CHECK ((logo_bytes IS NULL) = (logo_sha256 IS NULL)),
  CHECK ((logo_bytes IS NULL) = (logo_alt IS NULL)),
  CHECK (NOT is_default OR logo_bytes IS NULL)
);

ALTER TABLE app.tenant_branding ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.tenant_branding USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
GRANT SELECT ON app.tenant_branding TO s3c_app;
GRANT SELECT, INSERT, UPDATE ON app.tenant_branding TO s3c_platform;
