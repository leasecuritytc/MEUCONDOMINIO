/** Configuração do servidor web (BFF). Lida só no servidor e no middleware; nada aqui vai ao navegador. */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  return v;
}

export const env = {
  appUrl: () => required('APP_URL').replace(/\/$/, ''),
  apiUrl: () => required('API_URL').replace(/\/$/, ''),
  oidcIssuer: () => required('OIDC_ISSUER').replace(/\/$/, ''),
  /**
   * Endereço do Keycloak para chamadas servidor→servidor (token, chaves, logout). Opcional: em Docker o
   * navegador usa localhost:8080 (o emissor), mas o contêiner do web alcança o Keycloak por outro nome.
   */
  oidcInternalBase: () => (process.env.OIDC_INTERNAL_URL || required('OIDC_ISSUER')).replace(/\/$/, ''),
  oidcClientId: () => process.env.OIDC_CLIENT_ID ?? 's3c-web',
  sessionSecret: () => {
    const s = required('SESSION_SECRET');
    if (s.length < 32) throw new Error('SESSION_SECRET precisa ter pelo menos 32 caracteres');
    return s;
  },
  secureCookies: () => (process.env.APP_URL ?? '').startsWith('https://'),
};
