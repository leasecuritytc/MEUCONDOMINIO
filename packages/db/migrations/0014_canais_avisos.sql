-- 0014 — Canais dos avisos (M03, fase 2): preferências por pessoa, assinaturas de push e fila de entregas.
-- O mural (in_app) nunca passa por aqui. Aviso urgente e acesso físico não dependem de nenhum canal externo.

CREATE TABLE app.person_contact_prefs (
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  person_id   uuid NOT NULL,
  email       boolean,                    -- nulo = ainda não escolheu (vale o padrão do canal)
  push        boolean,
  sms         boolean,
  whatsapp    boolean,
  updated_by  uuid REFERENCES app.users(id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, person_id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id)
);

CREATE TABLE app.push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  person_id   uuid NOT NULL,
  endpoint    text NOT NULL CHECK (length(endpoint) BETWEEN 10 AND 600),
  p256dh      text CHECK (length(p256dh) <= 200),
  auth        text CHECK (length(auth) <= 100),
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz,
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id),
  UNIQUE (tenant_id, endpoint)
);
CREATE INDEX push_subscriptions_person ON app.push_subscriptions (tenant_id, person_id) WHERE revoked_at IS NULL;

CREATE TABLE app.notice_deliveries (
  tenant_id    uuid NOT NULL REFERENCES app.tenants(id),
  notice_id    uuid NOT NULL,
  person_id    uuid NOT NULL,
  channel      text NOT NULL CHECK (channel IN ('push','email','whatsapp','sms')),
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
  skip_reason  text CHECK (skip_reason IN ('no_contact','opted_out','no_consent','no_entitlement')),
  provider_id  text,
  error        text CHECK (length(error) <= 200),
  attempts     smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  queued_at    timestamptz NOT NULL DEFAULT now(),
  sent_at      timestamptz,
  PRIMARY KEY (notice_id, person_id, channel),
  FOREIGN KEY (tenant_id, notice_id) REFERENCES app.notices (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id),
  CHECK ((status = 'skipped') = (skip_reason IS NOT NULL)),
  CHECK (status <> 'sent' OR sent_at IS NOT NULL)
);
CREATE INDEX notice_deliveries_queue ON app.notice_deliveries (tenant_id, queued_at) WHERE status = 'queued';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['person_contact_prefs','push_subscriptions','notice_deliveries'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app, s3c_platform', t);   -- sem DELETE: revoga-se com data
  END LOOP;
END $$;
