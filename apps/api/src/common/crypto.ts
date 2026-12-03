import { createHash, createHmac, randomBytes } from 'node:crypto';
import { config } from '../config';

/** Token de convite: 256 bits aleatórios; só o SHA-256 vai para o banco. */
export function newInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export function cpfHash(cpf: string): string {
  return createHmac('sha256', config.cpfHmacKey()).update(cpf.replace(/\D/g, '')).digest('hex');
}
