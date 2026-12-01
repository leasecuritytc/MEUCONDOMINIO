-- 0009 — Financeiro (M05, sprint S7): conta Asaas do condomínio, competências, cobranças e eventos de webhook.
-- Dinheiro em centavos inteiros (bigint). Cobrança emitida é imutável: correção = cancelar e emitir nova.
-- A chave de API do Asaas fica cifrada (AES-256-GCM) e nunca volta ao cliente. Nada é apagado.

CREATE TABLE app.finance_settings (
  tenant_id      uuid PRIMARY KEY REFERENCES app.tenants(id),
  due_day        smallint NOT NULL DEFAULT 10 CHECK (due_day BETWEEN 1 AND 28),
  fine_bp        integer  NOT NULL DEFAULT 200 CHECK (fine_bp BETWEEN 0 AND 200),     -- multa máx. 2% (CC art. 1.336 §1º)
  interest_bp    integer  NOT NULL DEFAULT 100 CHECK (interest_bp BETWEEN 0 AND 100), -- juros de mora até 1% a.m.
  discount_bp    integer  NOT NULL DEFAULT 0 CHECK (discount_bp BETWEEN 0 AND 2000),
  discount_days  smallint NOT NULL DEFAULT 0 CHECK (discount_days BETWEEN 0 AND 30),
  updated_by     uuid REFERENCES app.users(id),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((discount_bp = 0) = (discount_days = 0))
);

CREATE TABLE app.asaas_connections (
  tenant_id           uuid PRIMARY KEY REFERENCES app.tenants(id),
  mode                text NOT NULL CHECK (mode IN ('mock','sandbox','production')),
  status              text NOT NULL DEFAULT 'not_connected' CHECK (status IN ('not_connected','validating','connected','disconnected')),
  api_key_enc         text,
  api_key_last4       text CHECK (api_key_last4 ~ '^.{4}$'),
  webhook_token_hash  text,
  account_cnpj        text CHECK (account_cnpj ~ '^[0-9]{14}$'),
  connected_at        timestamptz,
  disconnected_at     timestamptz,
  disconnect_reason   text,
  updated_by          uuid REFERENCES app.users(id),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'connected' OR (api_key_enc IS NOT NULL AND webhook_token_hash IS NOT NULL AND account_cnpj IS NOT NULL))
);

CREATE TABLE app.fee_periods (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  competence    text NOT NULL CHECK (competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  description   text NOT NULL CHECK (length(description) BETWEEN 3 AND 120),
  kind          text NOT NULL CHECK (kind IN ('ordinary','reserve','extra')),
  method        text NOT NULL CHECK (method IN ('ideal_fraction','equal','area')),
  total_cents   bigint NOT NULL CHECK (total_cents > 0),
  due_date      date NOT NULL,
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','issuing','issued','closed')),
  approved_by   uuid REFERENCES app.users(id),
  approved_at   timestamptz,
  issued_at     timestamptz,
  closed_at     timestamptz,
  created_by    uuid NOT NULL REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (status = 'draft' OR approved_at IS NOT NULL),
  CHECK (status <> 'closed' OR closed_at IS NOT NULL)
);
CREATE INDEX fee_periods_tenant ON app.fee_periods (tenant_id, competence DESC);

-- Para a multa do M04 apontar para a cobrança e a cobrança para a sanção.
ALTER TABLE app.ticket_sanctions ADD UNIQUE (tenant_id, id);
ALTER TABLE app.ticket_sanctions DROP CONSTRAINT ticket_sanctions_billing_status_check;
ALTER TABLE app.ticket_sanctions ADD CONSTRAINT ticket_sanctions_billing_status_check CHECK (billing_status IN ('pending_billing','billed'));

CREATE TABLE app.charges (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES app.tenants(id),
  period_id          uuid,
  sanction_id        uuid,
  unit_id            uuid NOT NULL,
  payer_person_id    uuid NOT NULL,
  kind               text NOT NULL CHECK (kind IN ('ordinary','reserve','extra','fine','other')),
  description        text NOT NULL CHECK (length(description) BETWEEN 3 AND 200),
  amount_cents       bigint NOT NULL CHECK (amount_cents > 0),
  due_date           date NOT NULL,
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','received','overdue','received_late','renegotiated','cancelled','refunded')),
  issue_status       text NOT NULL DEFAULT 'queued' CHECK (issue_status IN ('queued','issued','failed')),
  issue_error        text CHECK (length(issue_error) <= 300),
  asaas_customer_id  text,
  asaas_payment_id   text,
  external_reference text NOT NULL,
  invoice_url        text,
  boleto_url         text,
  barcode_line       text,
  pix_payload        text,
  fine_bp            integer NOT NULL DEFAULT 0 CHECK (fine_bp BETWEEN 0 AND 200),
  interest_bp        integer NOT NULL DEFAULT 0 CHECK (interest_bp BETWEEN 0 AND 100),
  paid_at            timestamptz,
  paid_cents         bigint CHECK (paid_cents > 0),
  paid_via           text CHECK (paid_via IN ('asaas','manual')),
  manual_reason      text CHECK (length(manual_reason) BETWEEN 10 AND 300),
  replaced_by        uuid,
  created_by         uuid REFERENCES app.users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, external_reference),
  FOREIGN KEY (tenant_id, period_id) REFERENCES app.fee_periods (tenant_id, id),
  FOREIGN KEY (tenant_id, sanction_id) REFERENCES app.ticket_sanctions (tenant_id, id),
  FOREIGN KEY (tenant_id, unit_id) REFERENCES app.units (tenant_id, id),
  FOREIGN KEY (tenant_id, payer_person_id) REFERENCES app.people (tenant_id, id),
  FOREIGN KEY (tenant_id, replaced_by) REFERENCES app.charges (tenant_id, id),
  CHECK ((paid_at IS NULL) = (paid_via IS NULL)),
  CHECK (paid_via IS DISTINCT FROM 'manual' OR manual_reason IS NOT NULL),
  CHECK (issue_status <> 'issued' OR asaas_payment_id IS NOT NULL),
  CHECK (status NOT IN ('received','received_late','confirmed') OR paid_at IS NOT NULL)
);
-- Uma cobrança viva por unidade em cada competência (reemissão só depois de cancelar).
CREATE UNIQUE INDEX charges_period_unit_uq ON app.charges (period_id, unit_id) WHERE period_id IS NOT NULL AND status NOT IN ('cancelled','refunded');
CREATE UNIQUE INDEX charges_sanction_uq ON app.charges (sanction_id) WHERE sanction_id IS NOT NULL AND status NOT IN ('cancelled','refunded');
CREATE UNIQUE INDEX charges_asaas_payment_uq ON app.charges (tenant_id, asaas_payment_id) WHERE asaas_payment_id IS NOT NULL;
CREATE INDEX charges_unit ON app.charges (tenant_id, unit_id, due_date);
CREATE INDEX charges_open ON app.charges (tenant_id, due_date) WHERE status IN ('pending','overdue');

ALTER TABLE app.ticket_sanctions ADD COLUMN charge_id uuid;
ALTER TABLE app.ticket_sanctions ADD FOREIGN KEY (tenant_id, charge_id) REFERENCES app.charges (tenant_id, id);

-- Webhook processado exatamente uma vez: o id do evento é único por condomínio.
CREATE TABLE app.asaas_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  event_id      text NOT NULL CHECK (length(event_id) BETWEEN 3 AND 120),
  type          text NOT NULL CHECK (length(type) BETWEEN 3 AND 60),
  payment_id    text,
  payload       jsonb NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  outcome       text,
  UNIQUE (tenant_id, event_id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['finance_settings','asaas_connections','fee_periods','charges','asaas_events'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    -- Sem DELETE para a API: nada é apagado (invariante 7).
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app, s3c_platform', t);
  END LOOP;
END $$;
