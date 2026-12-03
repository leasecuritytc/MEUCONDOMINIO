-- 0005 — Colaboradores e empresas terceirizadas (M02, E2.7 e E2.8, sprint S4).
-- Colaborador é uma pessoa (app.people) com um vínculo de trabalho (staff_assignments), não um morador.
-- Nada é apagado: empresas, vínculos e documentos são encerrados com data e motivo (invariante 7).
-- Não é folha/RH: não há salário, ponto legal nem eSocial. Entrada e saída são controle de acesso (M10).

CREATE TABLE app.service_companies (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES app.tenants(id),
  legal_name      text NOT NULL CHECK (length(legal_name) BETWEEN 2 AND 160),
  cnpj            text NOT NULL CHECK (cnpj ~ '^[0-9]{14}$'),
  service_type    text NOT NULL CHECK (length(service_type) BETWEEN 2 AND 80),
  contract_start  date NOT NULL,
  contract_end    date,
  contact_name    text,
  contact_phone   text,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  end_reason      text,
  UNIQUE (tenant_id, id),
  CHECK (contract_end IS NULL OR contract_end >= contract_start),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);
CREATE UNIQUE INDEX service_companies_cnpj_uq ON app.service_companies (tenant_id, cnpj) WHERE ended_at IS NULL;

CREATE TABLE app.staff_assignments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES app.tenants(id),
  person_id           uuid NOT NULL,
  scope               text NOT NULL CHECK (scope IN ('tenant_staff','unit_staff','service_provider')),
  function            text NOT NULL CHECK (function IN ('doorman','janitor','cleaning','gardener','security','admin','maintenance',
                        'housekeeper','nanny','caregiver','driver','waiter','cook','mechanic','receptionist','technician','other')),
  job_title           text,
  unit_id             uuid,
  service_company_id  uuid,
  employment_type     text NOT NULL CHECK (employment_type IN ('clt','outsourced','freelancer','temporary')),
  -- [{ "weekdays": [1,3,5], "startTime": "08:00", "endTime": "17:00" }]; endTime < startTime = vira a noite.
  access_windows      jsonb NOT NULL CHECK (jsonb_typeof(access_windows) = 'array' AND jsonb_array_length(access_windows) BETWEEN 1 AND 14),
  valid_from          date NOT NULL DEFAULT current_date,
  valid_to            date,
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','ended')),
  suspended_at        timestamptz,
  suspend_reason      text,
  ended_at            timestamptz,
  end_reason          text,
  version             integer NOT NULL DEFAULT 1,
  created_by          uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id),
  FOREIGN KEY (tenant_id, unit_id) REFERENCES app.units (tenant_id, id),
  FOREIGN KEY (tenant_id, service_company_id) REFERENCES app.service_companies (tenant_id, id),
  CHECK (scope <> 'unit_staff' OR unit_id IS NOT NULL),
  CHECK (scope = 'unit_staff' OR unit_id IS NULL),
  CHECK (employment_type <> 'outsourced' OR service_company_id IS NOT NULL),
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  CHECK ((status = 'ended') = (ended_at IS NOT NULL)),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL),
  CHECK ((status = 'suspended') = (suspended_at IS NOT NULL))
);
-- Um vínculo vivo por pessoa, escopo e unidade.
CREATE UNIQUE INDEX staff_active_uq ON app.staff_assignments
  (tenant_id, person_id, scope, coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status <> 'ended';
CREATE INDEX staff_company ON app.staff_assignments (tenant_id, service_company_id) WHERE status <> 'ended';

CREATE TABLE app.staff_documents (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenants(id),
  assignment_id  uuid NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('aso','nr35','nr10','contract','id_document','background_check','other')),
  description    text,
  expires_at     date,
  file_key       text,  -- arquivo no armazenamento de objetos (sprint de anexos); por ora só metadados
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  ended_at       timestamptz,
  end_reason     text,
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES app.staff_assignments (tenant_id, id),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);
CREATE INDEX staff_documents_expiry ON app.staff_documents (tenant_id, expires_at) WHERE ended_at IS NULL AND expires_at IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['service_companies','staff_assignments','staff_documents'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    -- Sem DELETE para a API: nada é apagado (invariante 7).
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
END $$;
