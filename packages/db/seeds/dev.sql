-- Dados de desenvolvimento (NUNCA em produção). Casam com infra/keycloak/s3c-users-0.json.
-- Idempotente: pode rodar várias vezes.
INSERT INTO app.tenants (id, segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'condominium', 'vertical',   'Residencial Jardim das Flores', '11222333000181', 'active', 120),
  ('b0000000-0000-4000-8000-00000000000b', 'condominium', 'horizontal', 'Condomínio Vila Serena',        '11444777000161', 'trial',  60)
ON CONFLICT (id) DO NOTHING;

INSERT INTO app.users (id, idp_subject, email, display_name) VALUES
  ('c0000000-0000-4000-8000-000000000001', '0b6f1c1e-0000-4000-8000-000000000001', 'superadmin@s3c.local', 'Superadmin SECURITY3C'),
  ('c0000000-0000-4000-8000-000000000002', '0b6f1c1e-0000-4000-8000-000000000002', 'sindica@s3c.local',    'Ana Síndica'),
  ('c0000000-0000-4000-8000-000000000003', '0b6f1c1e-0000-4000-8000-000000000003', 'morador@s3c.local',    'Bruno Morador')
ON CONFLICT (id) DO NOTHING;

-- Superadmin único (ADR-0022): só entra se ainda não houver um ativo.
INSERT INTO app.platform_admins (user_id, level)
SELECT 'c0000000-0000-4000-8000-000000000001', 'superadmin'
WHERE NOT EXISTS (SELECT 1 FROM app.platform_admins WHERE level = 'superadmin' AND revoked_at IS NULL)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO app.memberships (tenant_id, user_id, roles, status) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000002', '{syndic}', 'active'),
  ('b0000000-0000-4000-8000-00000000000b', 'c0000000-0000-4000-8000-000000000002', '{syndic}', 'active'),
  ('a0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000003', '{owner}',  'active')
ON CONFLICT (tenant_id, user_id) DO NOTHING;
