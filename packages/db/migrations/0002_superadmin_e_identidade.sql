-- M01 (S2): superadmin da plataforma e resolução de identidade para o seletor de condomínio.
-- Diretriz do proprietário: o superadmin acessa todos os condomínios; a auditoria segue exclusiva dele.

-- Tabela de plataforma (sem tenant_id): invisível para s3c_app (RLS ligada e sem política).
CREATE TABLE app.platform_admins (
  user_id     uuid PRIMARY KEY REFERENCES app.users(id),
  granted_at  timestamptz NOT NULL DEFAULT now(),
  granted_by  uuid REFERENCES app.users(id),
  revoked_at  timestamptz
);
ALTER TABLE app.platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app.platform_admins FROM s3c_app;
GRANT SELECT, INSERT, UPDATE ON app.platform_admins TO s3c_platform;

-- Perfil mínimo de quem fez login, sem depender de tenant (seletor e tela inicial).
CREATE OR REPLACE FUNCTION app.identity_profile(p_idp_subject text)
RETURNS TABLE (user_id uuid, display_name text, is_platform_admin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT u.id, u.display_name,
         EXISTS (SELECT 1 FROM app.platform_admins a WHERE a.user_id = u.id AND a.revoked_at IS NULL)
  FROM app.users u
  WHERE u.idp_subject = p_idp_subject
$$;
REVOKE ALL ON FUNCTION app.identity_profile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.identity_profile(text) TO s3c_app;

-- Vínculos ativos do usuário. Para o superadmin: todos os condomínios não cancelados,
-- com o papel platform_admin somado a qualquer papel que ele tenha no condomínio.
DROP FUNCTION app.resolve_identity(text);
CREATE FUNCTION app.resolve_identity(p_idp_subject text)
RETURNS TABLE (user_id uuid, tenant_id uuid, tenant_name text, roles text[], unit_ids uuid[], is_platform_admin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  WITH me AS (
    SELECT p.user_id, p.is_platform_admin FROM app.identity_profile(p_idp_subject) p
  ),
  active_m AS (
    SELECT m.* FROM app.memberships m JOIN me ON m.user_id = me.user_id
    WHERE m.status = 'active' AND (m.valid_to IS NULL OR m.valid_to > now())
  )
  SELECT me.user_id, t.id, t.legal_name, m.roles, m.unit_ids, false
  FROM me JOIN active_m m ON true JOIN app.tenants t ON t.id = m.tenant_id
  WHERE NOT me.is_platform_admin AND t.status IN ('trial', 'active', 'suspended')
  UNION ALL
  SELECT me.user_id, t.id, t.legal_name,
         ARRAY(SELECT DISTINCT r FROM unnest(coalesce(m.roles, '{}') || '{platform_admin}'::text[]) r ORDER BY r),
         coalesce(m.unit_ids, '{}'), true
  FROM me JOIN app.tenants t ON t.status <> 'cancelled'
  LEFT JOIN active_m m ON m.tenant_id = t.id
  WHERE me.is_platform_admin
  ORDER BY 3
$$;
REVOKE ALL ON FUNCTION app.resolve_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.resolve_identity(text) TO s3c_app;
