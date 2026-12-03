-- Executado uma única vez por ambiente, como superusuário do PostgreSQL (no Docker: automático).
-- s3c_admin    : dono do schema; usado SOMENTE por migrações.
-- s3c_app      : usado pela API dos condomínios; sujeito à RLS; não lê auditoria.
-- s3c_platform : usado SOMENTE pelo serviço do superadmin; BYPASSRLS; único que lê auditoria.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 's3c_admin') THEN
    CREATE ROLE s3c_admin LOGIN PASSWORD 's3c_admin_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 's3c_app') THEN
    CREATE ROLE s3c_app LOGIN PASSWORD 's3c_app_dev' NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 's3c_platform') THEN
    CREATE ROLE s3c_platform LOGIN PASSWORD 's3c_platform_dev' BYPASSRLS;
  END IF;
END $$;
-- Em produção as senhas vêm do gerenciador de segredos, nunca destes valores.
