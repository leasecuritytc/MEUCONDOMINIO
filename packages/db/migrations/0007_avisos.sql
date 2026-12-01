-- 0007 — Quadro de avisos (M03, sprint S5): avisos, histórico de versões e destinatários congelados.
-- Entrega por mural (in_app). Push, e-mail, WhatsApp e SMS entram na fase 2: a coluna `channels` já os aceita.
-- Nada é apagado: aviso é arquivado com data e motivo (invariante 7). Versões e destinatários só crescem.

CREATE TABLE app.notices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES app.tenants(id),
  title           text NOT NULL CHECK (length(title) BETWEEN 5 AND 120),
  body_markdown   text NOT NULL CHECK (length(body_markdown) BETWEEN 10 AND 10000),
  category        text NOT NULL CHECK (category IN ('general','maintenance','financial','security','event','assembly','rule')),
  priority        text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','important','urgent')),
  -- [{ "kind": "all" } | { "kind": "structures", "structureIds": [...] } | ...], validado pela API (Zod).
  audience        jsonb NOT NULL CHECK (jsonb_typeof(audience) = 'array' AND jsonb_array_length(audience) BETWEEN 1 AND 20),
  channels        text[] NOT NULL DEFAULT '{in_app}' CHECK (channels <@ ARRAY['in_app','push','email','whatsapp','sms'] AND 'in_app' = ANY (channels)),
  requires_ack    boolean NOT NULL DEFAULT false,
  pinned          boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','published','archived')),
  scheduled_at    timestamptz,
  published_at    timestamptz,
  expires_at      timestamptz,
  version         integer NOT NULL DEFAULT 1,
  author_id       uuid,
  recipients_count integer,
  archived_at     timestamptz,
  archive_reason  text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (status <> 'scheduled' OR scheduled_at IS NOT NULL),
  CHECK (status NOT IN ('published') OR published_at IS NOT NULL),
  CHECK ((status = 'archived') = (archived_at IS NOT NULL)),
  CHECK (archived_at IS NULL OR archive_reason IS NOT NULL),
  CHECK (expires_at IS NULL OR published_at IS NULL OR expires_at > published_at)
);
CREATE INDEX notices_mural ON app.notices (tenant_id, published_at DESC) WHERE status = 'published';
CREATE INDEX notices_due ON app.notices (tenant_id, scheduled_at) WHERE status = 'scheduled';

-- Histórico: cada edição de aviso publicado guarda o texto anterior.
CREATE TABLE app.notice_versions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  notice_id     uuid NOT NULL,
  version       integer NOT NULL,
  title         text NOT NULL,
  body_markdown text NOT NULL,
  edited_by     uuid,
  edited_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, notice_id) REFERENCES app.notices (tenant_id, id),
  UNIQUE (notice_id, version)
);

-- Destinatários congelados no momento da publicação (prova de alcance e de ciência).
CREATE TABLE app.notice_recipients (
  tenant_id       uuid NOT NULL REFERENCES app.tenants(id),
  notice_id       uuid NOT NULL,
  person_id       uuid NOT NULL,
  unit_id         uuid,
  has_login       boolean NOT NULL,
  opened_at       timestamptz,
  acknowledged_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notice_id, person_id),
  FOREIGN KEY (tenant_id, notice_id) REFERENCES app.notices (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id),
  FOREIGN KEY (tenant_id, unit_id) REFERENCES app.units (tenant_id, id),
  CHECK (acknowledged_at IS NULL OR opened_at IS NOT NULL)
);
CREATE INDEX notice_recipients_person ON app.notice_recipients (tenant_id, person_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notices','notice_versions','notice_recipients'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    -- Sem DELETE para a API: nada é apagado (invariante 7).
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
END $$;
-- Versões nunca mudam depois de gravadas.
REVOKE UPDATE ON app.notice_versions FROM s3c_app, s3c_platform;
