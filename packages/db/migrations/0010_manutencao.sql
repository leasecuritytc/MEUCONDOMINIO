-- 0010 — Manutenção, ordens de serviço e fornecedores (M06, sprint S8).
-- Ativos, planos preventivos, OS com cotações e níveis de aprovação, fornecedores e documentos de conformidade.
-- Nada é apagado: ativos, planos, fornecedores e documentos encerram-se com data e motivo; histórico da OS é só de inserção.

CREATE TABLE app.suppliers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES app.tenants(id),
  kind         text NOT NULL CHECK (kind IN ('company','individual')),
  name         text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  cnpj         text CHECK (cnpj ~ '^[0-9]{14}$'),
  cpf_enc      text,            -- autônomo: CPF cifrado (AES-256-GCM) e mascarado na tela
  cpf_hash     text,
  cpf_masked   text,
  specialties  text[] NOT NULL DEFAULT '{}',
  email        text CHECK (email = lower(email)),
  phone        text,
  notes        text CHECK (length(notes) <= 1000),
  created_at   timestamptz NOT NULL DEFAULT now(),
  ended_at     timestamptz,
  end_reason   text,
  UNIQUE (tenant_id, id),
  CHECK ((kind = 'company') = (cnpj IS NOT NULL)),
  CHECK ((kind = 'individual') = (cpf_enc IS NOT NULL)),
  CHECK ((cpf_enc IS NULL) = (cpf_hash IS NULL)),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);
CREATE UNIQUE INDEX suppliers_cnpj_uq ON app.suppliers (tenant_id, cnpj) WHERE cnpj IS NOT NULL AND ended_at IS NULL;
CREATE UNIQUE INDEX suppliers_cpf_uq ON app.suppliers (tenant_id, cpf_hash) WHERE cpf_hash IS NOT NULL AND ended_at IS NULL;

CREATE TABLE app.assets (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES app.tenants(id),
  name                 text NOT NULL CHECK (length(name) BETWEEN 2 AND 120),
  category             text NOT NULL CHECK (category IN ('elevator','pump','gate','generator','spda','extinguisher','water_tank','cctv','access_control','intercom','pool','other')),
  location             text CHECK (length(location) <= 120),
  public_visible       boolean NOT NULL DEFAULT false,  -- área comum: o morador vê as manutenções programadas
  default_supplier_id  uuid,
  notes                text CHECK (length(notes) <= 1000),
  created_at           timestamptz NOT NULL DEFAULT now(),
  ended_at             timestamptz,
  end_reason           text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, default_supplier_id) REFERENCES app.suppliers (tenant_id, id),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);

CREATE TABLE app.maintenance_plans (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES app.tenants(id),
  asset_id             uuid NOT NULL,
  title                text NOT NULL CHECK (length(title) BETWEEN 3 AND 120),
  interval_unit        text NOT NULL CHECK (interval_unit IN ('week','month','year')),
  interval_count       smallint NOT NULL CHECK (interval_count BETWEEN 1 AND 60),
  lead_days            smallint NOT NULL DEFAULT 15 CHECK (lead_days BETWEEN 0 AND 120),
  next_due             date NOT NULL,
  supplier_id          uuid,
  checklist            jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(checklist) = 'array' AND jsonb_array_length(checklist) <= 40),
  created_at           timestamptz NOT NULL DEFAULT now(),
  ended_at             timestamptz,
  end_reason           text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, asset_id) REFERENCES app.assets (tenant_id, id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES app.suppliers (tenant_id, id),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);

CREATE TABLE app.maintenance_settings (
  tenant_id               uuid PRIMARY KEY REFERENCES app.tenants(id),
  quote_threshold_cents   bigint NOT NULL DEFAULT 200000 CHECK (quote_threshold_cents > 0),   -- acima: exige cotações
  min_quotes              smallint NOT NULL DEFAULT 3 CHECK (min_quotes BETWEEN 1 AND 10),
  council_threshold_cents bigint NOT NULL DEFAULT 1000000 CHECK (council_threshold_cents > 0), -- acima: exige o conselho
  assembly_ceiling_cents  bigint CHECK (assembly_ceiling_cents > 0),                           -- acima do teto da convenção: assembleia
  updated_by              uuid REFERENCES app.users(id),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (council_threshold_cents >= quote_threshold_cents),
  CHECK (assembly_ceiling_cents IS NULL OR assembly_ceiling_cents >= council_threshold_cents)
);

CREATE TABLE app.compliance_documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES app.tenants(id),
  kind         text NOT NULL CHECK (kind IN ('avcb','spda','art','water_tank','elevator_contract','insurance','cnpj','other')),
  title        text NOT NULL CHECK (length(title) BETWEEN 3 AND 120),
  asset_id     uuid,
  supplier_id  uuid,
  issued_at    date NOT NULL,
  expires_at   date NOT NULL,
  notes        text CHECK (length(notes) <= 500),
  created_by   uuid NOT NULL REFERENCES app.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  ended_at     timestamptz,
  end_reason   text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, asset_id) REFERENCES app.assets (tenant_id, id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES app.suppliers (tenant_id, id),
  CHECK (expires_at > issued_at),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);
CREATE INDEX compliance_documents_exp ON app.compliance_documents (tenant_id, expires_at) WHERE ended_at IS NULL;

CREATE TABLE app.work_orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES app.tenants(id),
  protocol           bigint GENERATED ALWAYS AS IDENTITY,
  origin             text NOT NULL CHECK (origin IN ('preventive','corrective','improvement')),
  title              text NOT NULL CHECK (length(title) BETWEEN 5 AND 120),
  description        text CHECK (length(description) <= 4000),
  priority           text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','quoting','awaiting_approval','approved','scheduled','in_progress','on_hold','completed','accepted','rejected','cancelled')),
  asset_id           uuid,
  plan_id            uuid,
  plan_due           date,
  ticket_id          uuid,
  supplier_id        uuid,
  estimated_cents    bigint CHECK (estimated_cents > 0),
  approved_cents     bigint CHECK (approved_cents > 0),
  approval_level     text CHECK (approval_level IN ('syndic','council','assembly')),
  approval_note      text CHECK (length(approval_note) <= 300),
  approved_by        uuid REFERENCES app.users(id),
  approved_at        timestamptz,
  blocked_override   text CHECK (length(blocked_override) BETWEEN 10 AND 300),  -- fornecedor com documento vencido, liberado pelo síndico
  scheduled_for      timestamptz,
  started_at         timestamptz,
  completed_at       timestamptz,
  accepted_at        timestamptz,
  rejection_reason   text CHECK (length(rejection_reason) BETWEEN 10 AND 300),
  cancel_reason      text CHECK (length(cancel_reason) BETWEEN 10 AND 300),
  warranty_until     date,
  in_warranty        boolean NOT NULL DEFAULT false,
  rating             smallint CHECK (rating BETWEEN 1 AND 5),
  rating_comment     text CHECK (length(rating_comment) <= 500),
  checklist          jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(checklist) = 'array' AND jsonb_array_length(checklist) <= 40),
  public_notice      boolean NOT NULL DEFAULT false,
  created_by         uuid REFERENCES app.users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, asset_id) REFERENCES app.assets (tenant_id, id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES app.maintenance_plans (tenant_id, id),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES app.tickets (tenant_id, id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES app.suppliers (tenant_id, id),
  CHECK ((plan_id IS NULL) = (plan_due IS NULL)),
  CHECK (origin <> 'preventive' OR plan_id IS NOT NULL),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL),
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL),
  CHECK (status NOT IN ('approved','scheduled','in_progress','on_hold','completed','accepted') OR approved_at IS NOT NULL),
  CHECK (status NOT IN ('scheduled','in_progress','on_hold','completed','accepted') OR supplier_id IS NOT NULL),
  CHECK (status <> 'accepted' OR accepted_at IS NOT NULL)
);
-- Geração idempotente: no máximo uma OS por plano e vencimento.
CREATE UNIQUE INDEX work_orders_plan_due_uq ON app.work_orders (plan_id, plan_due) WHERE plan_id IS NOT NULL;
CREATE INDEX work_orders_status ON app.work_orders (tenant_id, status, created_at DESC);
CREATE INDEX work_orders_asset ON app.work_orders (tenant_id, asset_id, completed_at DESC);

CREATE TABLE app.work_order_quotes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenants(id),
  work_order_id  uuid NOT NULL,
  supplier_id    uuid NOT NULL,
  amount_cents   bigint NOT NULL CHECK (amount_cents > 0),
  deadline_days  smallint NOT NULL CHECK (deadline_days BETWEEN 1 AND 365),
  valid_until    date NOT NULL,
  notes          text CHECK (length(notes) <= 500),
  selected       boolean NOT NULL DEFAULT false,
  created_by     uuid NOT NULL REFERENCES app.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (work_order_id, supplier_id),
  FOREIGN KEY (tenant_id, work_order_id) REFERENCES app.work_orders (tenant_id, id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES app.suppliers (tenant_id, id)
);
CREATE UNIQUE INDEX work_order_quotes_selected_uq ON app.work_order_quotes (work_order_id) WHERE selected;

CREATE TABLE app.work_order_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenants(id),
  work_order_id  uuid NOT NULL,
  kind           text NOT NULL CHECK (length(kind) BETWEEN 3 AND 40),
  from_status    text,
  to_status      text,
  actor_user_id  uuid REFERENCES app.users(id),
  note           text CHECK (length(note) <= 500),
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, work_order_id) REFERENCES app.work_orders (tenant_id, id)
);
CREATE INDEX work_order_events_wo ON app.work_order_events (work_order_id, created_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['suppliers','assets','maintenance_plans','maintenance_settings','compliance_documents','work_orders','work_order_quotes','work_order_events'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
  -- Sem DELETE para a API (invariante 7). Eventos nunca mudam depois de gravados.
  FOREACH t IN ARRAY ARRAY['suppliers','assets','maintenance_plans','maintenance_settings','compliance_documents','work_orders','work_order_quotes'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app, s3c_platform', t);
  END LOOP;
  GRANT SELECT, INSERT ON app.work_order_events TO s3c_app, s3c_platform;
END $$;
