-- 0012 — LGPD (M14, sprint S10): pedidos do titular e anonimização.
-- Anonimizar zera os dados pessoais da pessoa, mas não apaga a linha nem o histórico financeiro (obrigação legal, art. 16, I).
-- A auditoria já é uma cadeia de hash (0001); aqui só ganha leitura para o superadmin (índices).

ALTER TABLE app.people ADD COLUMN anonymized_at timestamptz;

CREATE TABLE app.data_subject_requests (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES app.tenants(id),
  person_id         uuid NOT NULL,
  requester_user_id uuid NOT NULL REFERENCES app.users(id),
  kind              text NOT NULL CHECK (kind IN ('access','correction','anonymization','portability','objection','consent_revocation')),
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','fulfilled','rejected')),
  description       text NOT NULL CHECK (length(description) BETWEEN 10 AND 1000),
  opened_at         timestamptz NOT NULL DEFAULT now(),
  due_on            date NOT NULL,                              -- 15 dias (art. 19, II)
  handled_by        uuid REFERENCES app.users(id),
  resolution        text CHECK (length(resolution) BETWEEN 10 AND 1000),
  resolved_at       timestamptz,
  anonymized        boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id),
  CHECK (status NOT IN ('fulfilled','rejected') OR (resolution IS NOT NULL AND resolved_at IS NOT NULL AND handled_by IS NOT NULL)),
  CHECK (NOT anonymized OR (kind = 'anonymization' AND status = 'fulfilled'))
);
-- Um pedido do mesmo tipo em andamento por pessoa.
CREATE UNIQUE INDEX dsr_one_open ON app.data_subject_requests (tenant_id, person_id, kind) WHERE status IN ('open','in_review');
CREATE INDEX dsr_tenant_status ON app.data_subject_requests (tenant_id, status, due_on);

ALTER TABLE app.data_subject_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.data_subject_requests USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON app.data_subject_requests TO s3c_app, s3c_platform;

-- Leitura da auditoria por filtro (superadmin).
CREATE INDEX IF NOT EXISTS audit_log_action ON audit.audit_log ((payload->>'action'), occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_time ON audit.audit_log (occurred_at DESC);
