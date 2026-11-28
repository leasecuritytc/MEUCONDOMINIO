-- M01 (S2, parte 2): cadastro de contratante pelo superadmin, convites de uso único e aceite de termos.

ALTER TABLE app.tenants
  ADD COLUMN address    jsonb,
  ADD COLUMN created_by uuid REFERENCES app.users(id);

ALTER TABLE app.invitations
  ADD COLUMN revoked_at       timestamptz,
  ADD COLUMN revoked_by       uuid REFERENCES app.users(id),
  ADD COLUMN accepted_user_id uuid REFERENCES app.users(id),
  ADD COLUMN mandate_end      date;            -- fim do mandato, para convites de síndico

ALTER TABLE app.memberships
  ADD COLUMN mandate_end date;
CREATE INDEX invitations_tenant_created ON app.invitations (tenant_id, created_at DESC);

-- Aceites de termos e política (base para E8.4). Nunca apagado.
CREATE TABLE app.consents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES app.tenants(id),
  user_id      uuid NOT NULL REFERENCES app.users(id),
  document     text NOT NULL CHECK (document IN ('terms', 'privacy')),
  version      text NOT NULL,
  accepted_at  timestamptz NOT NULL DEFAULT now(),
  ip           inet,
  user_agent   text
);
ALTER TABLE app.consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.consents
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
GRANT SELECT, INSERT ON app.consents TO s3c_app;
GRANT SELECT, INSERT, UPDATE ON app.consents TO s3c_platform;

-- Prévia pública do convite pelo hash do token (a página de aceite ainda não tem login).
-- Devolve só o necessário para a tela; o e-mail completo serve para conferência no servidor.
CREATE OR REPLACE FUNCTION app.invitation_by_token(p_token_hash text)
RETURNS TABLE (id uuid, tenant_id uuid, tenant_name text, role text, email text, unit_id uuid,
               expires_at timestamptz, consumed_at timestamptz, revoked_at timestamptz, existing_subject text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT i.id, i.tenant_id, t.legal_name, i.role, i.email, i.unit_id, i.expires_at, i.consumed_at, i.revoked_at,
         (SELECT u.idp_subject FROM app.users u WHERE u.email = i.email)
  FROM app.invitations i JOIN app.tenants t ON t.id = i.tenant_id
  WHERE i.token_hash = p_token_hash AND t.status <> 'cancelled'
$$;
REVOKE ALL ON FUNCTION app.invitation_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_by_token(text) TO s3c_app;

-- Consome o convite de forma atômica: confere validade e e-mail, cria ou reaproveita o usuário,
-- cria ou amplia o vínculo e marca o convite como usado. Erros com SQLSTATE próprio (S3xxx).
CREATE OR REPLACE FUNCTION app.accept_invitation(
  p_token_hash text, p_idp_subject text, p_email text, p_display_name text, p_cpf_hash text)
RETURNS TABLE (user_id uuid, tenant_id uuid, role text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  inv  app.invitations%ROWTYPE;
  uid  uuid;
BEGIN
  SELECT * INTO inv FROM app.invitations WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'convite inexistente' USING ERRCODE = 'S3001'; END IF;
  IF inv.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'convite revogado' USING ERRCODE = 'S3001'; END IF;
  IF inv.consumed_at IS NOT NULL THEN RAISE EXCEPTION 'convite já usado' USING ERRCODE = 'S3002'; END IF;
  IF inv.expires_at <= now() THEN RAISE EXCEPTION 'convite expirado' USING ERRCODE = 'S3003'; END IF;
  IF inv.email <> lower(p_email) THEN RAISE EXCEPTION 'e-mail diferente do convite' USING ERRCODE = 'S3001'; END IF;

  SELECT u.id INTO uid FROM app.users u WHERE u.email = inv.email;
  IF uid IS NULL THEN
    INSERT INTO app.users (idp_subject, email, display_name, cpf_hash)
      VALUES (p_idp_subject, inv.email, p_display_name, p_cpf_hash) RETURNING id INTO uid;
  ELSIF NOT EXISTS (SELECT 1 FROM app.users u WHERE u.id = uid AND u.idp_subject = p_idp_subject) THEN
    RAISE EXCEPTION 'conta de outra pessoa' USING ERRCODE = 'S3004';
  END IF;

  INSERT INTO app.memberships (tenant_id, user_id, roles, unit_ids, status, mandate_end)
    VALUES (inv.tenant_id, uid, ARRAY[inv.role],
            CASE WHEN inv.unit_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[inv.unit_id] END, 'active', inv.mandate_end)
  ON CONFLICT ON CONSTRAINT memberships_tenant_id_user_id_key DO UPDATE
    SET roles    = ARRAY(SELECT DISTINCT r FROM unnest(app.memberships.roles || EXCLUDED.roles) r ORDER BY r),
        unit_ids = ARRAY(SELECT DISTINCT x FROM unnest(app.memberships.unit_ids || EXCLUDED.unit_ids) x),
        status   = 'active',
        valid_to = NULL,
        mandate_end = coalesce(EXCLUDED.mandate_end, app.memberships.mandate_end),
        version  = app.memberships.version + 1;

  UPDATE app.invitations SET consumed_at = now(), accepted_user_id = uid WHERE id = inv.id;
  RETURN QUERY SELECT uid, inv.tenant_id, inv.role;
END $$;
REVOKE ALL ON FUNCTION app.accept_invitation(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.accept_invitation(text, text, text, text, text) TO s3c_app;
