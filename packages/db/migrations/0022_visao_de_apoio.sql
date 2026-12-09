-- Visão de apoio (somente leitura): o superadmin enxerga o sistema como um usuário do condomínio
-- para analisar um problema. As duas funções só devolvem dados quando quem chama é o superadmin ativo.

-- Usuários com vínculo ativo no condomínio (nunca o superadmin nem admins da plataforma).
CREATE FUNCTION app.support_users(p_actor_subject text, p_tenant uuid)
RETURNS TABLE (user_id uuid, display_name text, roles text[], unit_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT u.id, u.display_name, m.roles, m.unit_ids
  FROM app.identity_profile(p_actor_subject) me
  JOIN app.memberships m ON m.tenant_id = p_tenant AND m.status = 'active' AND (m.valid_to IS NULL OR m.valid_to > now())
  JOIN app.users u ON u.id = m.user_id
  WHERE me.is_platform_admin
    AND NOT EXISTS (SELECT 1 FROM app.platform_admins a WHERE a.user_id = u.id AND a.revoked_at IS NULL)
  ORDER BY u.display_name
$$;
REVOKE ALL ON FUNCTION app.support_users(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.support_users(text, uuid) TO s3c_app;

-- Um usuário específico (mesmas regras).
CREATE FUNCTION app.support_target(p_actor_subject text, p_tenant uuid, p_user uuid)
RETURNS TABLE (user_id uuid, display_name text, roles text[], unit_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT s.user_id, s.display_name, s.roles, s.unit_ids FROM app.support_users(p_actor_subject, p_tenant) s WHERE s.user_id = p_user
$$;
REVOKE ALL ON FUNCTION app.support_target(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.support_target(text, uuid, uuid) TO s3c_app;
