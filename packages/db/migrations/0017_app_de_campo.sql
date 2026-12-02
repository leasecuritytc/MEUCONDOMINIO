-- 0017 — App de campo (fase 2, item 4): visitas (chegada e saída) do executante e chaves de idempotência
-- para reenviar, sem duplicar, o que foi feito sem sinal. Sem geolocalização (dado pessoal desnecessário).

CREATE TABLE app.work_order_visits (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  work_order_id uuid NOT NULL,
  user_id       uuid NOT NULL REFERENCES app.users(id),
  arrived_at    timestamptz NOT NULL,
  left_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, work_order_id) REFERENCES app.work_orders (tenant_id, id),
  CHECK (left_at IS NULL OR left_at >= arrived_at)
);
-- Uma visita aberta por OS e executante.
CREATE UNIQUE INDEX work_order_visits_open_uq ON app.work_order_visits (tenant_id, work_order_id, user_id) WHERE left_at IS NULL;
CREATE INDEX work_order_visits_wo ON app.work_order_visits (tenant_id, work_order_id, arrived_at);

CREATE TABLE app.field_actions (
  tenant_id  uuid NOT NULL REFERENCES app.tenants(id),
  user_id    uuid NOT NULL REFERENCES app.users(id),
  key        uuid NOT NULL,
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, key)
);

ALTER TABLE app.work_order_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.field_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.work_order_visits USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON app.field_actions USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON app.work_order_visits, app.field_actions TO s3c_app, s3c_platform;
