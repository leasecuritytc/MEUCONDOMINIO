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
  /**
   * Endereço do realm para chamadas servidor→servidor (chaves, token, administração). Opcional: em Docker o
   * emissor dos tokens é o endereço público (localhost:8080), mas o contêiner alcança o Keycloak por outro nome.
   */
  oidcInternalBase: () => (process.env.OIDC_INTERNAL_URL || required('OIDC_ISSUER')).replace(/\/$/, ''),
  /** Base da API de administração do Keycloak (…/realms/x → …/admin/realms/x). */
  keycloakAdminBase: () => config.oidcInternalBase().replace('/realms/', '/admin/realms/'),
  keycloakAdminClientId: () => process.env.KEYCLOAK_ADMIN_CLIENT_ID ?? 's3c-api-admin',
  keycloakAdminClientSecret: () => required('KEYCLOAK_ADMIN_CLIENT_SECRET'),
  /** URL pública do web, para montar o link do convite. */
  appUrl: () => required('APP_URL').replace(/\/$/, ''),
  /** Chave do HMAC de CPF (o CPF em claro nunca é gravado em app.users). */
  cpfHmacKey: () => required('CPF_HMAC_KEY'),
  /** Chave da cifra de dados pessoais (CPF). Em produção, chave de dados do KMS. */
  piiEncKey: () => required('PII_ENC_KEY'),
  /** Pasta dos anexos (plantas, croquis, fotos). No VPS é um volume persistente com backup. */
  uploadDir: () => process.env.UPLOAD_DIR || './data/uploads',
  /** Pasta das fotos e vídeos do condomínio. No VPS é um volume persistente incluído no backup. */
  mediaDir: () => process.env.MEDIA_DIR || './data/media',
};
