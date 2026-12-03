// Gera a configuração do Keycloak para o VPS a partir dos arquivos do staging, trocando:
// endereços (https://DOMINIO), segredo do cliente s3c-api-admin e TODAS as senhas de demonstração (aleatórias).
// O superadmin de demonstração vira o seu login (ADMIN_EMAIL), com senha temporária e troca obrigatória.
// Uso (feito pelo instalar.sh): DOMINIO=... ADMIN_EMAIL=... KC_API_ADMIN_SECRET=... node infra/vps/preparar.mjs
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const need = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`Defina ${k}`);
  return v;
};
const dominio = need('DOMINIO');
const adminEmail = need('ADMIN_EMAIL').toLowerCase();
const apiSecret = need('KC_API_ADMIN_SECRET');
const out = join(here, 'gerado', 'keycloak');
const credFile = join(here, 'gerado', 'credenciais.txt');
if (existsSync(join(out, 's3c-users-0.json'))) {
  console.log('configuração do Keycloak já gerada (gerado/keycloak); mantendo as senhas atuais');
  process.exit(0);
}

// Senha legível e forte: 4 blocos de 4 caracteres sem ambiguidade (ex.: Kq7m-x3Tz-…), > 10 caracteres.
const ALF = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
const senha = () => Array.from({ length: 4 }, () => Array.from(randomBytes(4), (b) => ALF[b % ALF.length]).join('')).join('-');

const realm = JSON.parse(readFileSync(join(here, '..', 'keycloak', 's3c-realm.json'), 'utf8'));
const base = `https://${dominio}`;
for (const c of realm.clients) {
  if (c.clientId === 's3c-web') {
    c.redirectUris = [`${base}/*`];
    c.webOrigins = [base];
    c.attributes['post.logout.redirect.uris'] = `${base}/*`;
  }
  if (c.clientId === 's3c-api-admin') c.secret = apiSecret;
}
realm.sslRequired = 'external';

const users = JSON.parse(readFileSync(join(here, '..', 'keycloak', 's3c-users-0.json'), 'utf8'));
const linhas = [];
for (const u of users.users) {
  const s = senha();
  if (u.username === 'superadmin@s3c.local') {
    u.username = adminEmail;
    u.email = adminEmail;
    u.firstName = 'Superadmin';
    u.lastName = 'SECURITY3C';
    u.credentials = [{ type: 'password', value: s, temporary: true }];
    u.requiredActions = ['UPDATE_PASSWORD'];
    linhas.unshift(`SUPERADMIN (você)   login: ${adminEmail}   senha temporária: ${s}   (troca no 1º acesso + aplicativo autenticador)`);
  } else {
    u.credentials = [{ type: 'password', value: s, temporary: false }];
    linhas.push(`demonstração        login: ${(u.email ?? u.username).padEnd(22)} senha: ${s}`);
  }
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 's3c-realm.json'), JSON.stringify(realm, null, 2));
writeFileSync(join(out, 's3c-users-0.json'), JSON.stringify(users, null, 2));
writeFileSync(
  credFile,
  [`MEU CONDOMINIO — ${base}`, `Gerado em ${new Date().toISOString()}. Guarde em local seguro e apague deste servidor depois.`, '', ...linhas, ''].join('\n'),
  { mode: 0o600 },
);
console.log('configuração do Keycloak gerada em infra/vps/gerado/');
