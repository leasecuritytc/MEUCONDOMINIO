import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { config } from '../config';

/**
 * Cifra de dados pessoais sensíveis (CPF) com AES-256-GCM. Formato: v1.<iv>.<tag>.<dados> (base64url).
 * Em produção a chave vem do KMS (envelope); aqui, de PII_ENC_KEY.
 */
let key: Buffer | undefined;
const k = () => (key ??= createHash('sha256').update(config.piiEncKey()).digest());

export function encryptPII(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k(), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptPII(token: string): string {
  const [v, iv, tag, data] = token.split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('formato de dado cifrado inválido');
  const d = createDecipheriv('aes-256-gcm', k(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}
