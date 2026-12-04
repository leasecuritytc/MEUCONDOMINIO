-- Cartão de cadastro do condomínio, etapa 1: ficha do imóvel por link.
-- O superadmin gera um link de uso exclusivo e com validade; o síndico preenche sem conta
-- (rascunho salvo), envia; o superadmin revisa e aprova. Na aprovação nascem o contratante,
-- a estrutura, as unidades, as áreas comuns e o convite do síndico.
--
-- A ficha existe ANTES do condomínio: é uma tabela da plataforma (como catalog_items), com RLS
-- ligada e sem política, invisível ao s3c_app. O acesso público passa só pelas funções
-- SECURITY DEFINER abaixo, que recebem o SHA-256 do token (o token em claro nunca é gravado).
-- Nada é apagado: a ficha é revogada, recusada ou aprovada; anexos são encerrados.

CREATE TABLE app.property_intakes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash     text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  label          text NOT NULL CHECK (length(label) BETWEEN 2 AND 120),       -- referência interna do superadmin
  contact_name   text CHECK (contact_name IS NULL OR length(contact_name) BETWEEN 2 AND 120),
  status         text NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open','submitted','returned','approved','rejected','revoked')),
  data           jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) < 262144),
  current_step   smallint NOT NULL DEFAULT 0 CHECK (current_step BETWEEN 0 AND 20),
  expires_at     timestamptz NOT NULL,
  first_opened_at timestamptz,
  last_saved_at  timestamptz,
  submitted_at   timestamptz,
  submit_ip      inet,
  submit_ua      text,
  privacy_version text,
  review_note    text CHECK (review_note IS NULL OR length(review_note) <= 2000),
  reviewed_by    uuid REFERENCES app.users(id),
  reviewed_at    timestamptz,
  tenant_id      uuid REFERENCES app.tenants(id),                             -- preenchido na aprovação
  created_by     uuid NOT NULL REFERENCES app.users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'approved' OR tenant_id IS NOT NULL),
  CHECK (status NOT IN ('submitted','approved') OR submitted_at IS NOT NULL)
);
CREATE INDEX property_intakes_created ON app.property_intakes (created_at DESC);

CREATE TABLE app.property_intake_files (
  id           uuid PRIMARY KEY,
  intake_id    uuid NOT NULL REFERENCES app.property_intakes(id),
  kind         text NOT NULL CHECK (kind IN ('floor_plan','sketch','photo','document')),
  original_name text NOT NULL CHECK (length(original_name) BETWEEN 1 AND 200),
  mime         text NOT NULL CHECK (mime IN ('application/pdf','image/png','image/jpeg','image/webp')),
  size_bytes   integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 15728640),
  sha256       text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key  text NOT NULL UNIQUE CHECK (storage_key ~ '^intakes/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|png|jpg|webp)$'),
  uploaded_at  timestamptz NOT NULL DEFAULT now(),
  ended_at     timestamptz,
  end_reason   text,
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);
CREATE INDEX property_intake_files_intake ON app.property_intake_files (intake_id) WHERE ended_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['property_intakes','property_intake_files'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM s3c_app', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_platform', t);
  END LOOP;
END $$;

-- ---------- Perfil do imóvel no condomínio ----------
-- Dados descritivos que vieram da ficha (tipo, portaria, vagas, infraestrutura). Configuração, não regra.
ALTER TABLE app.tenants
  ADD COLUMN property  jsonb CHECK (property IS NULL OR jsonb_typeof(property) = 'object'),
  ADD COLUMN intake_id uuid REFERENCES app.property_intakes(id);

-- Áreas comuns (lazer e apoio). Base para reservas (M07) e para o mural e a página do condomínio.
CREATE TABLE app.common_areas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id),
  kind        text NOT NULL CHECK (kind ~ '^[a-z_]{2,40}$'),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  quantity    smallint NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 50),
  capacity    smallint CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 5000),
  hours       text CHECK (hours IS NULL OR length(hours) <= 80),
  bookable    boolean NOT NULL DEFAULT false,
  notes       text CHECK (notes IS NULL OR length(notes) <= 300),
  created_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  end_reason  text,
  UNIQUE (tenant_id, id),
  CHECK (ended_at IS NULL OR end_reason IS NOT NULL)
);
CREATE UNIQUE INDEX common_areas_name_uq ON app.common_areas (tenant_id, lower(name)) WHERE ended_at IS NULL;
ALTER TABLE app.common_areas ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.common_areas
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON app.common_areas TO s3c_app, s3c_platform;

-- ---------- Acesso público pelo token ----------
-- Erros: S4001 link inválido ou revogado; S4002 ficha já enviada ou encerrada; S4003 link expirado;
-- S4004 limite de anexos.

CREATE OR REPLACE FUNCTION app.intake_lock(p_token_hash text, p_for_edit boolean)
RETURNS app.property_intakes
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r app.property_intakes%ROWTYPE;
BEGIN
  SELECT * INTO r FROM app.property_intakes WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND OR r.status = 'revoked' THEN RAISE EXCEPTION 'link inválido' USING ERRCODE = 'S4001'; END IF;
  IF p_for_edit THEN
    IF r.status NOT IN ('open','returned') THEN RAISE EXCEPTION 'ficha encerrada para edição' USING ERRCODE = 'S4002'; END IF;
    IF r.expires_at <= now() THEN RAISE EXCEPTION 'link expirado' USING ERRCODE = 'S4003'; END IF;
  END IF;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION app.intake_lock(text, boolean) FROM PUBLIC;

-- Leitura pública: devolve a ficha (inclusive expirada ou já enviada, para a tela explicar a situação).
CREATE OR REPLACE FUNCTION app.intake_public_get(p_token_hash text)
RETURNS TABLE (id uuid, status text, data jsonb, current_step smallint, expires_at timestamptz,
               last_saved_at timestamptz, submitted_at timestamptz, review_note text, contact_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r app.property_intakes%ROWTYPE;
BEGIN
  r := app.intake_lock(p_token_hash, false);
  IF r.first_opened_at IS NULL THEN
    UPDATE app.property_intakes SET first_opened_at = now() WHERE property_intakes.id = r.id;
  END IF;
  RETURN QUERY SELECT r.id, r.status, r.data, r.current_step, r.expires_at, r.last_saved_at, r.submitted_at,
                      CASE WHEN r.status = 'returned' THEN r.review_note END, r.contact_name;
END $$;

CREATE OR REPLACE FUNCTION app.intake_public_save(p_token_hash text, p_data jsonb, p_step smallint)
RETURNS TABLE (id uuid, last_saved_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r app.property_intakes%ROWTYPE;
BEGIN
  r := app.intake_lock(p_token_hash, true);
  RETURN QUERY UPDATE app.property_intakes i SET data = p_data, current_step = p_step, last_saved_at = now()
    WHERE i.id = r.id RETURNING i.id, i.last_saved_at;
END $$;

CREATE OR REPLACE FUNCTION app.intake_public_submit(p_token_hash text, p_data jsonb, p_ip text, p_ua text, p_privacy_version text)
RETURNS TABLE (id uuid, submitted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r app.property_intakes%ROWTYPE;
BEGIN
  r := app.intake_lock(p_token_hash, true);
  RETURN QUERY UPDATE app.property_intakes i
    SET data = p_data, status = 'submitted', submitted_at = now(), last_saved_at = now(),
        submit_ip = nullif(p_ip, '')::inet, submit_ua = left(p_ua, 300), privacy_version = p_privacy_version
    WHERE i.id = r.id RETURNING i.id, i.submitted_at;
END $$;

CREATE OR REPLACE FUNCTION app.intake_public_files(p_token_hash text)
RETURNS TABLE (id uuid, kind text, original_name text, mime text, size_bytes integer, uploaded_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r app.property_intakes%ROWTYPE;
BEGIN
  r := app.intake_lock(p_token_hash, false);
  RETURN QUERY SELECT f.id, f.kind, f.original_name, f.mime, f.size_bytes, f.uploaded_at
    FROM app.property_intake_files f WHERE f.intake_id = r.id AND f.ended_at IS NULL ORDER BY f.uploaded_at;
END $$;

CREATE OR REPLACE FUNCTION app.intake_public_add_file(
  p_token_hash text, p_id uuid, p_kind text, p_name text, p_mime text, p_size integer, p_sha256 text, p_key text, p_max integer)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r app.property_intakes%ROWTYPE;
BEGIN
  r := app.intake_lock(p_token_hash, true);
  IF (SELECT count(*) FROM app.property_intake_files f WHERE f.intake_id = r.id AND f.ended_at IS NULL) >= p_max THEN
    RAISE EXCEPTION 'limite de anexos' USING ERRCODE = 'S4004';
  END IF;
  IF p_key <> format('intakes/%s/%s', r.id, p_id) || substring(p_key from '\.[a-z]+$') THEN
    RAISE EXCEPTION 'chave de armazenamento inválida' USING ERRCODE = 'S4001';
  END IF;
  INSERT INTO app.property_intake_files (id, intake_id, kind, original_name, mime, size_bytes, sha256, storage_key)
    VALUES (p_id, r.id, p_kind, p_name, p_mime, p_size, p_sha256, p_key);
  RETURN r.id;
END $$;

CREATE OR REPLACE FUNCTION app.intake_public_end_file(p_token_hash text, p_file_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE r app.property_intakes%ROWTYPE;
BEGIN
  r := app.intake_lock(p_token_hash, true);
  UPDATE app.property_intake_files f SET ended_at = now(), end_reason = 'removido pelo síndico'
    WHERE f.id = p_file_id AND f.intake_id = r.id AND f.ended_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'anexo não encontrado' USING ERRCODE = 'S4001'; END IF;
  RETURN r.id;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'app.intake_public_get(text)',
    'app.intake_public_save(text, jsonb, smallint)',
    'app.intake_public_submit(text, jsonb, text, text, text)',
    'app.intake_public_files(text)',
    'app.intake_public_add_file(text, uuid, text, text, text, integer, text, text, integer)',
    'app.intake_public_end_file(text, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO s3c_app', f);
  END LOOP;
END $$;
