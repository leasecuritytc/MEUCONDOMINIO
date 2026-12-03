-- ADR-0022: superadmin único, admins de plataforma subordinados e relatórios sob solicitação.
-- Diretriz do proprietário (03/12/2026): existe UM ÚNICO superadmin. Ele cria admins subordinados,
-- com acessos definidos por ele. Auditoria, dashboard, relatórios e documentação são só dele.

-- ---------- Superadmin único + admins subordinados ----------
ALTER TABLE app.platform_admins
  ADD COLUMN level         text NOT NULL DEFAULT 'superadmin' CHECK (level IN ('superadmin', 'admin')),
  ADD COLUMN scopes        text[] NOT NULL DEFAULT '{}',
  ADD COLUMN revoked_by    uuid REFERENCES app.users(id),
  ADD COLUMN revoke_reason text,
  ADD COLUMN updated_at    timestamptz NOT NULL DEFAULT now();

-- Bases antigas com mais de um superadmin ativo: fica o mais antigo; os demais viram admin sem acesso
-- (o superadmin decide depois o que cada um pode fazer). Nada é apagado.
UPDATE app.platform_admins a SET level = 'admin', scopes = '{}'
WHERE a.revoked_at IS NULL
  AND a.user_id <> (SELECT p.user_id FROM app.platform_admins p WHERE p.revoked_at IS NULL ORDER BY p.granted_at, p.user_id LIMIT 1);

-- Daqui em diante, quem entra pela aplicação é admin subordinado.
ALTER TABLE app.platform_admins ALTER COLUMN level SET DEFAULT 'admin';

-- No máximo um superadmin ativo, garantido pelo banco.
CREATE UNIQUE INDEX platform_admins_superadmin_unico ON app.platform_admins ((true))
  WHERE level = 'superadmin' AND revoked_at IS NULL;

-- Escopos conhecidos; o superadmin não tem lista (tem tudo). Revogação exige motivo.
ALTER TABLE app.platform_admins
  ADD CONSTRAINT platform_admins_escopos CHECK (
    scopes <@ ARRAY['tenants.read', 'tenants.provision', 'billing', 'commissions', 'incidents']::text[]
    AND (level = 'admin' OR cardinality(scopes) = 0)
  ),
  ADD CONSTRAINT platform_admins_revogacao CHECK (revoked_at IS NULL OR (revoke_reason IS NOT NULL AND length(trim(revoke_reason)) >= 5) OR level = 'superadmin');

-- Ninguém apaga linha; só o dono do schema (migração ou procedimento de transferência)
-- cria, promove, rebaixa ou revoga o superadmin. A API da plataforma só mexe em admins.
CREATE FUNCTION app.platform_admins_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  is_owner boolean := current_user = (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'app.platform_admins'::regclass);
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'administradores da plataforma não são apagados: revogue com data e motivo' USING ERRCODE = 'S3101';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'não é permitido trocar o usuário de um administrador' USING ERRCODE = 'S3101';
  END IF;
  IF NOT is_owner AND (
       NEW.level = 'superadmin' AND (TG_OP = 'INSERT' OR OLD.level <> 'superadmin')
    OR TG_OP = 'UPDATE' AND OLD.level = 'superadmin' AND (NEW.level <> 'superadmin' OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
  ) THEN
    RAISE EXCEPTION 'o superadmin é único e só muda pelo procedimento de transferência' USING ERRCODE = 'S3102';
  END IF;
  IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER platform_admins_guard BEFORE INSERT OR UPDATE OR DELETE ON app.platform_admins
  FOR EACH ROW EXECUTE FUNCTION app.platform_admins_guard();

-- Transferência do superadmin (ex.: venda da empresa). Só o dono do schema executa, via psql;
-- a API não tem acesso. O anterior fica revogado com motivo; o novo assume sem escopos.
CREATE FUNCTION app.transfer_superadmin(p_to uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN RAISE EXCEPTION 'informe o motivo da transferência'; END IF;
  UPDATE app.platform_admins SET revoked_at = now(), revoke_reason = p_reason
    WHERE level = 'superadmin' AND revoked_at IS NULL AND user_id <> p_to;
  INSERT INTO app.platform_admins (user_id, level, scopes) VALUES (p_to, 'superadmin', '{}')
  ON CONFLICT (user_id) DO UPDATE
    SET level = 'superadmin', scopes = '{}', revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL, granted_at = now(), granted_by = NULL;
END $$;
REVOKE ALL ON FUNCTION app.transfer_superadmin(uuid, text) FROM PUBLIC;

-- Perfil de quem fez login: is_platform_admin passa a significar "o superadmin" (acesso a tudo e a
-- todos os condomínios). Admins subordinados recebem nível e escopos, sem acesso aos condomínios.
DROP FUNCTION app.identity_profile(text);
CREATE FUNCTION app.identity_profile(p_idp_subject text)
RETURNS TABLE (user_id uuid, display_name text, is_platform_admin boolean, platform_level text, platform_scopes text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT u.id, u.display_name,
         coalesce(a.level = 'superadmin', false),
         a.level,
         coalesce(a.scopes, '{}')
  FROM app.users u
  LEFT JOIN app.platform_admins a ON a.user_id = u.id AND a.revoked_at IS NULL
  WHERE u.idp_subject = p_idp_subject
$$;
REVOKE ALL ON FUNCTION app.identity_profile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.identity_profile(text) TO s3c_app;

-- ---------- Relatórios e documentação sob solicitação ----------
-- O condomínio solicita; só o superadmin gera e lê o documento.
CREATE TABLE app.report_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES app.tenants(id),
  kind         text NOT NULL CHECK (kind IN ('consultoria', 'financeiro', 'chamados', 'manutencao', 'cadastro', 'privacidade')),
  purpose      text NOT NULL CHECK (length(trim(purpose)) BETWEEN 10 AND 1000),
  period_from  date NOT NULL,
  period_to    date NOT NULL,
  status       text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'in_progress', 'delivered', 'rejected', 'cancelled')),
  requested_by uuid NOT NULL REFERENCES app.users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  handled_by   uuid REFERENCES app.users(id),
  closed_at    timestamptz,
  close_note   text,
  CHECK (period_to >= period_from AND period_to - period_from <= 1830),
  CHECK ((status IN ('requested', 'in_progress')) = (closed_at IS NULL)),
  CHECK (status IN ('requested', 'in_progress') OR (close_note IS NOT NULL AND length(trim(close_note)) >= 5)),
  UNIQUE (tenant_id, id)
);
CREATE INDEX report_requests_status ON app.report_requests (status, requested_at);
CREATE INDEX report_requests_tenant ON app.report_requests (tenant_id, requested_at DESC);

CREATE TABLE app.report_documents (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenants(id),
  request_id     uuid,
  kind           text NOT NULL CHECK (kind IN ('consultoria', 'financeiro', 'chamados', 'manutencao', 'cadastro', 'privacidade')),
  period_from    date NOT NULL,
  period_to      date NOT NULL,
  content        jsonb NOT NULL,
  content_sha256 char(64) NOT NULL,
  generated_by   uuid NOT NULL REFERENCES app.users(id),
  generated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (period_to >= period_from),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, request_id) REFERENCES app.report_requests (tenant_id, id)
);
CREATE INDEX report_documents_tenant ON app.report_documents (tenant_id, generated_at DESC);

ALTER TABLE app.report_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.report_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.report_requests USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON app.report_documents USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

-- Condomínio: abre e acompanha a solicitação; só pode cancelar (status/encerramento).
GRANT SELECT, INSERT ON app.report_requests TO s3c_app;
GRANT UPDATE (status, closed_at, close_note) ON app.report_requests TO s3c_app;
GRANT SELECT, INSERT, UPDATE ON app.report_requests TO s3c_platform;
-- Documento gerado: a API do condomínio não tem acesso algum; o superadmin só grava e lê (imutável).
REVOKE ALL ON app.report_documents FROM s3c_app;
GRANT SELECT, INSERT ON app.report_documents TO s3c_platform;
