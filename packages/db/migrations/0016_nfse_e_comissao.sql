-- 0016 — NFS-e da mensalidade e comissão de revendedores (fase 2, item 3).
-- Tudo de plataforma: o s3c_app não enxerga nada. Nada é apagado (invariante 7).

ALTER TABLE app.platform_invoices
  ADD COLUMN nfse_issued_at   timestamptz,
  ADD COLUMN nfse_verification text CHECK (length(nfse_verification) <= 40),
  ADD COLUMN nfse_pdf_url     text,
  ADD COLUMN nfse_iss_cents   bigint CHECK (nfse_iss_cents >= 0),
  ADD COLUMN nfse_error       text CHECK (length(nfse_error) <= 300),
  ADD COLUMN nfse_attempts    integer NOT NULL DEFAULT 0 CHECK (nfse_attempts >= 0),
  ADD COLUMN nfse_cancel_reason text CHECK (length(nfse_cancel_reason) <= 300),
  ADD CONSTRAINT platform_invoices_nfse_ck CHECK (nfse_status <> 'authorized' OR (nfse_number IS NOT NULL AND nfse_issued_at IS NOT NULL));
CREATE UNIQUE INDEX platform_invoices_nfse_number_uq ON app.platform_invoices (nfse_number) WHERE nfse_number IS NOT NULL;

CREATE TABLE app.resellers (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL CHECK (length(name) BETWEEN 3 AND 120),
  document              text NOT NULL UNIQUE CHECK (document ~ '^([0-9]{11}|[0-9]{14})$'),
  pix_key_type          text NOT NULL CHECK (pix_key_type IN ('cpf','cnpj','email','phone','random')),
  pix_key_enc           text NOT NULL,                              -- cifrada (dado sensível)
  pix_key_last4         text NOT NULL CHECK (length(pix_key_last4) = 4),
  default_commission_bp integer NOT NULL CHECK (default_commission_bp BETWEEN 1 AND 5000),
  created_by            uuid NOT NULL REFERENCES app.users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  ended_at              timestamptz,
  ended_reason          text CHECK (length(ended_reason) BETWEEN 10 AND 300),
  CHECK ((ended_at IS NULL) = (ended_reason IS NULL))
);

CREATE TABLE app.reseller_tenants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id   uuid NOT NULL REFERENCES app.resellers(id),
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  commission_bp integer NOT NULL CHECK (commission_bp BETWEEN 1 AND 5000),
  started_on    date NOT NULL DEFAULT current_date,
  ended_on      date,
  ended_reason  text CHECK (length(ended_reason) BETWEEN 10 AND 300),
  created_by    uuid NOT NULL REFERENCES app.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((ended_on IS NULL) = (ended_reason IS NULL)),
  CHECK (ended_on IS NULL OR ended_on >= started_on)
);
-- Um revendedor vigente por condomínio.
CREATE UNIQUE INDEX reseller_tenants_active_uq ON app.reseller_tenants (tenant_id) WHERE ended_on IS NULL;

CREATE TABLE app.commission_transfers (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reseller_id          uuid NOT NULL REFERENCES app.resellers(id),
  status               text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval','processing','paid','failed','cancelled')),
  amount_cents         bigint NOT NULL CHECK (amount_cents > 0),
  entries_count        integer NOT NULL CHECK (entries_count > 0),
  destination_name     text NOT NULL,
  destination_document text NOT NULL,
  pix_key_last4        text NOT NULL,
  requested_by         uuid NOT NULL REFERENCES app.users(id),
  requested_at         timestamptz NOT NULL DEFAULT now(),
  approved_by          uuid REFERENCES app.users(id),
  approved_at          timestamptz,
  executed_at          timestamptz,
  provider_id          text,
  failure              text CHECK (length(failure) <= 300),
  cancelled_at         timestamptz,
  cancel_reason        text CHECK (length(cancel_reason) BETWEEN 10 AND 300),
  CHECK (status <> 'paid' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND executed_at IS NOT NULL AND provider_id IS NOT NULL)),
  CHECK (status <> 'failed' OR failure IS NOT NULL),
  CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
-- Um repasse em aberto por revendedor.
CREATE UNIQUE INDEX commission_transfers_open_uq ON app.commission_transfers (reseller_id) WHERE status IN ('pending_approval','processing','failed');

CREATE TABLE app.commission_entries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id),
  invoice_id    uuid NOT NULL,
  reseller_id   uuid NOT NULL REFERENCES app.resellers(id),
  base_cents    bigint NOT NULL CHECK (base_cents > 0),
  commission_bp integer NOT NULL CHECK (commission_bp BETWEEN 1 AND 5000),
  amount_cents  bigint NOT NULL CHECK (amount_cents > 0),
  status        text NOT NULL DEFAULT 'accrued' CHECK (status IN ('accrued','in_transfer','paid','cancelled')),
  transfer_id   uuid REFERENCES app.commission_transfers(id),
  accrued_at    timestamptz NOT NULL DEFAULT now(),
  cancel_reason text CHECK (length(cancel_reason) <= 300),
  UNIQUE (invoice_id),                                              -- uma comissão por fatura paga
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES app.platform_invoices (tenant_id, id),
  CHECK (status NOT IN ('in_transfer','paid') OR transfer_id IS NOT NULL),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL)
);
CREATE INDEX commission_entries_reseller ON app.commission_entries (reseller_id, status);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['resellers','reseller_tenants','commission_transfers','commission_entries'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM s3c_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
END $$;
