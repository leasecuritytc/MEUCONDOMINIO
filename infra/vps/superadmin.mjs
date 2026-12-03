// Liga o superadmin da plataforma ao seu e-mail (ADMIN_EMAIL). Idempotente; roda no job "setup".
// O id do Keycloak (idp_subject) é o mesmo do superadmin de demonstração, renomeado pelo preparar.mjs.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../packages/db/package.json', import.meta.url));
const pg = require('pg');

const email = (process.env.ADMIN_EMAIL ?? '').toLowerCase();
if (!email) throw new Error('Defina ADMIN_EMAIL');
const client = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
await client.connect();
try {
  const id = 'c0000000-0000-4000-8000-000000000001';
  await client.query(
    `INSERT INTO app.users (id, idp_subject, email, display_name)
     VALUES ($1, '0b6f1c1e-0000-4000-8000-000000000001', $2, 'Superadmin SECURITY3C')
     ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email`,
    [id, email],
  );
  await client.query('INSERT INTO app.platform_admins (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [id]);
  console.log(`superadmin ligado a ${email}`);
} finally {
  await client.end();
}
