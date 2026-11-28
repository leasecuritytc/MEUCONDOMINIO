// Carrega os dados de desenvolvimento (seeds/dev.sql) como s3c_admin. Bloqueado em produção.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

if (process.env.NODE_ENV === 'production') {
  console.error('Seed de desenvolvimento não pode rodar em produção.');
  process.exit(1);
}
const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error('Defina DATABASE_ADMIN_URL (veja .env.example).');
  process.exit(1);
}
const sql = await readFile(join(dirname(fileURLToPath(import.meta.url)), '..', 'seeds', 'dev.sql'), 'utf8');
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(sql);
  console.log('seed de desenvolvimento aplicado');
} finally {
  await client.end();
}
