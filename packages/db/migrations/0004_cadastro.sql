-- M02 (S3): estrutura, unidades, pessoas, vínculos (ocupações), veículos e pets.
-- Invariantes: tenant_id NOT NULL + RLS em tudo; chaves estrangeiras compostas (tenant_id, id)
-- impedem referenciar registro de outro condomínio (a checagem de FK ignora a RLS);
-- nada é apagado: encerra-se com data e motivo.

CREATE TABLE app.structures (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  parent_id   uuid,
  kind        text NOT NULL CHECK (kind IN ('block','tower','wing','floor','street','court','sector')),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  sort_order  integer NOT NULL DEFAULT 0,
  depth       smallint NOT NULL DEFAULT 1 CHECK (depth BETWEEN 1 AND 3),
  created_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  end_reason  text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, parent_id) REFERENCES app.structures (tenant_id, id)
);
CREATE UNIQUE INDEX structures_name_uq ON app.structures
  (tenant_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) WHERE ended_at IS NULL;

CREATE TABLE app.units (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES app.tenants(id),
  structure_id    uuid,
  code            text NOT NULL CHECK (length(code) BETWEEN 1 AND 30),
  kind            text NOT NULL CHECK (kind IN ('apartment','house','lot','commercial_room','store','garage','other')),
  floor           smallint,
  area_m2         numeric(11,2) CHECK (area_m2 > 0),
  ideal_fraction  numeric(12,8) CHECK (ideal_fraction > 0 AND ideal_fraction <= 1),
  parking_spots   smallint NOT NULL DEFAULT 0 CHECK (parking_spots >= 0),
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  end_reason      text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, structure_id) REFERENCES app.structures (tenant_id, id)
);
CREATE UNIQUE INDEX units_code_uq ON app.units
  (tenant_id, coalesce(structure_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(code)) WHERE ended_at IS NULL;

-- Pessoas do condomínio (com ou sem login). CPF cifrado pela aplicação (AES-256-GCM),
-- HMAC para evitar duplicidade e versão mascarada para a tela.
CREATE TABLE app.people (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  user_id     uuid REFERENCES app.users(id),
  full_name   text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 160),
  cpf_enc     text,
  cpf_hash    text,
  cpf_masked  text,
  email       text CHECK (email = lower(email)),
  phone       text,
  birth_date  date,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  end_reason  text,
  UNIQUE (tenant_id, id),
  CHECK ((cpf_enc IS NULL) = (cpf_hash IS NULL))
);
CREATE UNIQUE INDEX people_cpf_uq ON app.people (tenant_id, cpf_hash) WHERE cpf_hash IS NOT NULL AND ended_at IS NULL;
CREATE INDEX people_name ON app.people (tenant_id, lower(full_name));

CREATE TABLE app.occupancies (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid NOT NULL REFERENCES app.tenants(id),
  unit_id                   uuid NOT NULL,
  person_id                 uuid NOT NULL,
  relation                  text NOT NULL CHECK (relation IN ('owner','tenant','dependent','resident','employee')),
  is_financial_responsible  boolean NOT NULL DEFAULT false,
  starts_on                 date NOT NULL DEFAULT current_date,
  ends_on                   date,
  end_reason                text,
  created_at                timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, unit_id) REFERENCES app.units (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id),
  CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CHECK (ends_on IS NULL OR end_reason IS NOT NULL)
);
-- No máximo um responsável financeiro ativo por unidade; sem vínculo ativo duplicado.
CREATE UNIQUE INDEX occupancies_one_payer ON app.occupancies (unit_id) WHERE is_financial_responsible AND ends_on IS NULL;
CREATE UNIQUE INDEX occupancies_active_uq ON app.occupancies (unit_id, person_id, relation) WHERE ends_on IS NULL;

CREATE TABLE app.vehicles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  unit_id     uuid NOT NULL,
  person_id   uuid,
  kind        text NOT NULL CHECK (kind IN ('car','motorcycle','truck','bicycle','other')),
  plate       text CHECK (plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  brand       text,
  model       text,
  color       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  end_reason  text,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES app.units (tenant_id, id),
  FOREIGN KEY (tenant_id, person_id) REFERENCES app.people (tenant_id, id),
  CHECK (kind = 'bicycle' OR plate IS NOT NULL)
);
CREATE UNIQUE INDEX vehicles_plate_uq ON app.vehicles (tenant_id, plate) WHERE plate IS NOT NULL AND ended_at IS NULL;

CREATE TABLE app.pets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  unit_id     uuid NOT NULL,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  species     text NOT NULL CHECK (species IN ('dog','cat','bird','other')),
  breed       text,
  size        text CHECK (size IN ('small','medium','large')),
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  end_reason  text,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES app.units (tenant_id, id)
);

-- ---------- RLS ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['structures','units','people','occupancies','vehicles','pets'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    -- Sem DELETE para a API: nada é apagado (invariante 7).
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
END $$;

-- Caminho legível da estrutura ("Bloco A › Andar 3"), respeitando a RLS de quem chama.
CREATE OR REPLACE FUNCTION app.structure_path(p_id uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE up AS (
    SELECT id, parent_id, name, 1 AS lvl FROM app.structures WHERE id = p_id
    UNION ALL
    SELECT s.id, s.parent_id, s.name, up.lvl + 1 FROM app.structures s JOIN up ON s.id = up.parent_id
  )
  SELECT coalesce(string_agg(name, ' › ' ORDER BY lvl DESC), '') FROM up
$$;
GRANT EXECUTE ON FUNCTION app.structure_path(uuid) TO s3c_app, s3c_platform;
