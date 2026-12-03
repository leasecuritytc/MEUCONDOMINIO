function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.API_PORT ?? 3001),
  databaseUrl: () => required('DATABASE_URL'),
  /** Usuário de banco do superadmin (BYPASSRLS). Usado só pelas rotas /platform. */
  platformDatabaseUrl: () => required('DATABASE_PLATFORM_URL'),
  oidcIssuer: () => required('OIDC_ISSUER'),
  oidcAudience: () => required('OIDC_AUDIENCE'),
  /** Base da API de administração do Keycloak, derivada do emissor (…/realms/x → …/admin/realms/x). */
  keycloakAdminBase: () => required('OIDC_ISSUER').replace('/realms/', '/admin/realms/'),
  keycloakAdminClientId: () => process.env.KEYCLOAK_ADMIN_CLIENT_ID ?? 's3c-api-admin',
  keycloakAdminClientSecret: () => required('KEYCLOAK_ADMIN_CLIENT_SECRET'),
  /** URL pública do web, para montar o link do convite. */
  appUrl: () => required('APP_URL').replace(/\/$/, ''),
  /** Chave do HMAC de CPF (o CPF em claro nunca é gravado em app.users). */
  cpfHmacKey: () => required('CPF_HMAC_KEY'),
  /** Chave da cifra de dados pessoais (CPF). Em produção, chave de dados do KMS. */
  piiEncKey: () => required('PII_ENC_KEY'),
};
