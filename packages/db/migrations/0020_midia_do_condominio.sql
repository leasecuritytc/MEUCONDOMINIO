-- 0020 — Fotos e vídeos do condomínio (página do condomínio, capa do início e galerias).
-- Os arquivos ficam numa pasta do servidor (MEDIA_DIR); aqui só o registro, com o tipo conferido pelos bytes.
-- Envio, edição e arquivamento só pelo superadmin (white-label). Nada é apagado: arquiva-se com data e motivo.
-- Número 0020: 0018 e 0019 estão reservados pelos PRs do superadmin único e da ficha do imóvel.

CREATE TABLE app.tenant_media (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenants(id),
  kind           text NOT NULL CHECK (kind IN ('photo','video')),
  mime           text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','video/mp4','video/webm')),
  title          text NOT NULL CHECK (length(title) BETWEEN 3 AND 80),
  alt_text       text NOT NULL CHECK (length(alt_text) BETWEEN 10 AND 250),
  area           text NOT NULL CHECK (area IN ('facade','gatehouse','pool','party_hall','playground','gym','garden','garage','other')),
  -- Caminho relativo gerado pela API (media/<tenant>/<uuid>.<ext>); o nome original nunca vira caminho.
  storage_key    text NOT NULL UNIQUE CHECK (storage_key ~ '^media/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm)$'),
  size_bytes     bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 209715200),
  sha256         text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  is_cover       boolean NOT NULL DEFAULT false,
  position       integer NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 999),
  created_by     uuid REFERENCES app.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  archived_at    timestamptz,
  archive_reason text,
  UNIQUE (tenant_id, id),
  CHECK ((kind = 'photo') = (mime LIKE 'image/%')),
  CHECK (kind = 'photo' OR NOT is_cover),
  CHECK (kind = 'video' OR size_bytes <= 10485760),
  CHECK ((archived_at IS NULL) = (archive_reason IS NULL)),
  CHECK (archived_at IS NULL OR NOT is_cover)
);
-- Uma única capa ativa por condomínio.
CREATE UNIQUE INDEX tenant_media_cover_uq ON app.tenant_media (tenant_id) WHERE is_cover AND archived_at IS NULL;
CREATE INDEX tenant_media_active ON app.tenant_media (tenant_id, kind, position, created_at) WHERE archived_at IS NULL;

ALTER TABLE app.tenant_media ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.tenant_media USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
-- Sem DELETE: nada é apagado (invariante 7).
GRANT SELECT, INSERT, UPDATE ON app.tenant_media TO s3c_app, s3c_platform;
