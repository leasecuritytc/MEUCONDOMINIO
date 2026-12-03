-- 0015 — Incidentes de segurança com dados pessoais (LGPD art. 48, Res. CD/ANPD 15/2024).
-- Nada é apagado: o incidente é encerrado com data e motivo; o histórico é uma linha do tempo só de inclusão.

CREATE TABLE app.security_incidents (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES app.tenants(id),
  number                integer NOT NULL CHECK (number > 0),
  title                 text NOT NULL CHECK (length(title) BETWEEN 5 AND 120),
  description           text NOT NULL CHECK (length(description) BETWEEN 20 AND 4000),
  occurred_at           timestamptz,
  aware_at              timestamptz NOT NULL,
  nature                text[] NOT NULL CHECK (cardinality(nature) >= 1 AND nature <@ ARRAY['confidentiality','integrity','availability']),
  data_categories       text[] NOT NULL CHECK (cardinality(data_categories) >= 1 AND data_categories <@ ARRAY['identification','contact','financial','credentials','health','biometric','children','location','documents']),
  subjects              text[] NOT NULL CHECK (cardinality(subjects) >= 1 AND subjects <@ ARRAY['residents','employees','providers','visitors','minors']),
  affected_count        integer CHECK (affected_count >= 0),
  cause                 text CHECK (length(cause) <= 2000),
  consequences          text CHECK (length(consequences) <= 2000),
  containment           text NOT NULL CHECK (length(containment) BETWEEN 10 AND 2000),
  status                text NOT NULL DEFAULT 'open' CHECK (status IN ('open','assessed','reported','closed')),
  risk_level            text CHECK (risk_level IN ('low','medium','high')),
  relevant_risk         boolean,
  justification         text CHECK (length(justification) BETWEEN 20 AND 2000),
  dpo_name              text CHECK (length(dpo_name) <= 120),
  dpo_contact           text CHECK (length(dpo_contact) <= 200),
  deadline_at           timestamptz,                               -- só quando o risco é relevante
  anpd_protocol         text CHECK (length(anpd_protocol) <= 80),
  anpd_reported_at      timestamptz,
  anpd_delay_reason     text CHECK (length(anpd_delay_reason) <= 1000),
  subjects_notified_at  timestamptz,
  subjects_notified_via text CHECK (length(subjects_notified_via) <= 300),
  closed_at             timestamptz,
  closure_reason        text CHECK (length(closure_reason) BETWEEN 10 AND 1000),
  created_by            uuid NOT NULL REFERENCES app.users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (occurred_at IS NULL OR occurred_at <= aware_at),
  CHECK (status = 'open' OR (risk_level IS NOT NULL AND relevant_risk IS NOT NULL AND justification IS NOT NULL)),
  CHECK (relevant_risk IS NOT TRUE OR deadline_at IS NOT NULL),
  CHECK ((anpd_protocol IS NULL) = (anpd_reported_at IS NULL)),
  CHECK ((subjects_notified_at IS NULL) = (subjects_notified_via IS NULL)),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL AND closure_reason IS NOT NULL))
);
CREATE INDEX security_incidents_tenant ON app.security_incidents (tenant_id, status, aware_at DESC);

CREATE TABLE app.security_incident_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  incident_id uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('created','assessed','note','anpd_reported','subjects_notified','closed')),
  text        text NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  created_by  uuid NOT NULL REFERENCES app.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, incident_id) REFERENCES app.security_incidents (tenant_id, id)
);
CREATE INDEX security_incident_events_incident ON app.security_incident_events (tenant_id, incident_id, created_at);

ALTER TABLE app.security_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.security_incident_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.security_incidents USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON app.security_incident_events USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON app.security_incidents TO s3c_app, s3c_platform;
GRANT SELECT, INSERT ON app.security_incident_events TO s3c_app, s3c_platform;
