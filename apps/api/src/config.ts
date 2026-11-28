function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.API_PORT ?? 3001),
  databaseUrl: () => required('DATABASE_URL'),
  oidcIssuer: () => required('OIDC_ISSUER'),
  oidcAudience: () => required('OIDC_AUDIENCE'),
};
