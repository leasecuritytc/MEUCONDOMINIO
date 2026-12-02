-- 0011 — Billing da plataforma (M13, sprint S9): o condomínio paga a SECURITY3C pela conta Asaas da SECURITY3C.
-- Separado do M05 (moradores → condomínio). Catálogo e configuração da conta SECURITY3C são tabelas de PLATAFORMA
-- (sem tenant_id, invisíveis ao s3c_app). Contrato, assinatura e faturas têm tenant_id e RLS: o síndico lê só as suas.
-- Contrato é versionado e imutável (nova versão a cada mudança); fatura emitida não muda (ajuste = crédito ou complemento).

-- ---------- Plataforma (só s3c_platform) ----------
CREATE TABLE app.catalog_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]{2,40}$'),
  kind             text NOT NULL CHECK (kind IN ('plan','addon_fixed','addon_metered','service_recurring','service_one_time','equipment_lease')),
  name             text NOT NULL CHECK (length(name) BETWEEN 3 AND 120),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  floor_cents      bigint NOT NULL DEFAULT 0 CHECK (floor_cents >= 0),     -- piso do plano
  included_qty     integer NOT NULL DEFAULT 0 CHECK (included_qty >= 0),   -- franquia do add-on medido
  overage_cents    bigint NOT NULL DEFAULT 0 CHECK (overage_cents >= 0),   -- excedente por unidade medida
  entitlements     text[] NOT NULL DEFAULT '{}',                           -- módulos/canais que o item liga
  created_at       timestamptz NOT NULL DEFAULT now(),
  retired_at       timestamptz,
  retire_reason    text,
  CHECK (retired_at IS NULL OR retire_reason IS NOT NULL),
  CHECK (kind = 'plan' OR floor_cents = 0),
  CHECK (kind = 'addon_metered' OR (included_qty = 0 AND overage_cents = 0))
);

CREATE TABLE app.platform_asaas_config (
  id                 boolean PRIMARY KEY DEFAULT true CHECK (id),          -- uma única, da SECURITY3C
  environment        text NOT NULL CHECK (environment IN ('mock','sandbox','production')),
  api_key_enc        text NOT NULL,
  api_key_last4      text NOT NULL CHECK (api_key_last4 ~ '^.{4}$'),
  webhook_token_hash text NOT NULL,
  account_cnpj       text NOT NULL CHECK (account_cnpj ~ '^[0-9]{14}$'),
  nfse               jsonb NOT NULL DEFAULT '{}',                          -- código de serviço, ISS, retenção, quando emitir
  updated_by         uuid REFERENCES app.users(id),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.platform_asaas_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     text NOT NULL UNIQUE CHECK (length(event_id) BETWEEN 3 AND 120),
  type         text NOT NULL CHECK (length(type) BETWEEN 3 AND 60),
  payment_id   text,
  payload      jsonb NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  outcome      text
);

-- ---------- Por condomínio (RLS) ----------
CREATE TABLE app.contracts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES app.tenants(id),
  version            integer NOT NULL CHECK (version >= 1),
  current            boolean NOT NULL DEFAULT true,
  starts_on          date NOT NULL,
  units_contracted   integer NOT NULL CHECK (units_contracted > 0),
  discount_bp        integer NOT NULL DEFAULT 0 CHECK (discount_bp BETWEEN 0 AND 10000),
  loyalty_months     integer NOT NULL DEFAULT 0 CHECK (loyalty_months BETWEEN 0 AND 60),
  billing_day        smallint NOT NULL DEFAULT 10 CHECK (billing_day BETWEEN 1 AND 28),
  past_due_days      smallint NOT NULL DEFAULT 15,
  restricted_days    smallint NOT NULL DEFAULT 30,
  suspended_days     smallint NOT NULL DEFAULT 60,
  items              jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 40),  -- cópia do catálogo no dia
  note               text CHECK (length(note) <= 500),
  created_by         uuid NOT NULL REFERENCES app.users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  accepted_by        uuid REFERENCES app.users(id),
  accepted_at        timestamptz,
  UNIQUE (tenant_id, version),
  UNIQUE (tenant_id, id),
  CHECK (past_due_days >= 1 AND restricted_days > past_due_days AND suspended_days > restricted_days),
  CHECK ((accepted_by IS NULL) = (accepted_at IS NULL))
);
-- Um contrato vigente por condomínio.
CREATE UNIQUE INDEX contracts_one_current ON app.contracts (tenant_id) WHERE current;

CREATE TABLE app.subscriptions (
  tenant_id           uuid PRIMARY KEY REFERENCES app.tenants(id),
  status              text NOT NULL DEFAULT 'trial' CHECK (status IN ('trial','active','past_due','restricted','suspended','cancelled')),
  trial_ends_on       date,
  grace_until         date,
  grace_reason        text CHECK (length(grace_reason) BETWEEN 10 AND 300),
  status_changed_at   timestamptz NOT NULL DEFAULT now(),
  cancel_reason       text CHECK (length(cancel_reason) BETWEEN 10 AND 300),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK ((grace_until IS NULL) = (grace_reason IS NULL)),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL)
);

CREATE TABLE app.platform_invoices (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES app.tenants(id),
  kind               text NOT NULL DEFAULT 'monthly' CHECK (kind IN ('monthly','complement')),
  cycle              text NOT NULL CHECK (cycle ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  contract_version   integer NOT NULL,
  due_date           date NOT NULL,
  lines              jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) >= 1),
  total_cents        bigint NOT NULL CHECK (total_cents > 0),
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','paid','overdue','paid_late','cancelled','credited')),
  issue_error        text CHECK (length(issue_error) <= 300),
  external_reference text NOT NULL,
  asaas_payment_id   text,
  invoice_url        text,
  bank_slip_url      text,
  barcode_line       text,
  pix_payload        text,
  paid_at            timestamptz,
  paid_cents         bigint CHECK (paid_cents > 0),
  nfse_status        text NOT NULL DEFAULT 'pending' CHECK (nfse_status IN ('pending','scheduled','authorized','error','cancelled')),
  nfse_number        text,
  cancel_reason      text CHECK (length(cancel_reason) BETWEEN 10 AND 300),
  created_by         uuid REFERENCES app.users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, external_reference),
  FOREIGN KEY (tenant_id, contract_version) REFERENCES app.contracts (tenant_id, version),
  CHECK (status NOT IN ('issued','paid','overdue','paid_late') OR asaas_payment_id IS NOT NULL),
  CHECK (status NOT IN ('paid','paid_late') OR paid_at IS NOT NULL),
  CHECK (status NOT IN ('cancelled','credited') OR cancel_reason IS NOT NULL)
);
-- Uma fatura mensal viva por condomínio e ciclo (a geração do ciclo é idempotente).
CREATE UNIQUE INDEX platform_invoices_cycle_uq ON app.platform_invoices (tenant_id, cycle) WHERE kind = 'monthly' AND status NOT IN ('cancelled','credited');
CREATE UNIQUE INDEX platform_invoices_payment_uq ON app.platform_invoices (asaas_payment_id) WHERE asaas_payment_id IS NOT NULL;
CREATE INDEX platform_invoices_open ON app.platform_invoices (due_date) WHERE status IN ('issued','overdue');

-- Consumo medido (WhatsApp, SMS, dispositivos): idempotente por evento, fechado no fim do ciclo.
CREATE TABLE app.usage_counters (
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  meter         text NOT NULL CHECK (meter IN ('whatsapp_conversation','sms','email','device')),
  cycle         text NOT NULL CHECK (cycle ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  quantity      bigint NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  last_event_id text,
  PRIMARY KEY (tenant_id, meter, cycle)
);

DO $$
DECLARE t text;
BEGIN
  -- Plataforma: RLS ligada e sem política; o s3c_app não enxerga nada.
  FOREACH t IN ARRAY ARRAY['catalog_items','platform_asaas_config','platform_asaas_events'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM s3c_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
  -- Por condomínio: isolamento por tenant; sem DELETE para ninguém (invariante 7).
  FOREACH t IN ARRAY ARRAY['contracts','subscriptions','platform_invoices','usage_counters'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
END $$;
-- O síndico lê o contrato, a assinatura e as faturas do próprio condomínio e aceita o contrato; nada além disso.
GRANT SELECT ON app.contracts, app.subscriptions, app.platform_invoices, app.usage_counters TO s3c_app;
GRANT UPDATE (accepted_by, accepted_at) ON app.contracts TO s3c_app;
