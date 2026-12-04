import { Injectable } from '@nestjs/common';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { config } from '../config';

/**
 * Armazenamento de anexos em pasta local (volume do VPS, com backup).
 * As chaves são geradas pela API (intakes/<ficha>/<uuid>.<ext>); o nome original nunca vira caminho.
 */
@Injectable()
export class IntakeStorage {
  private root(): string {
    return resolve(config.uploadDir());
  }

  private pathOf(key: string): string {
    if (!/^intakes\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|png|jpg|webp)$/.test(key)) throw new Error('chave de anexo inválida');
    const root = this.root();
    const full = resolve(join(root, key));
    if (!full.startsWith(root + sep)) throw new Error('chave de anexo fora da pasta');
    return full;
  }

  /** Grava de forma atômica (arquivo temporário + rename), sem sobrescrever permissões amplas. */
  async put(key: string, bytes: Buffer): Promise<void> {
    const full = this.pathOf(key);
    await mkdir(dirname(full), { recursive: true, mode: 0o750 });
    const tmp = `${full}.part`;
    await writeFile(tmp, bytes, { mode: 0o640, flag: 'wx' });
    await rename(tmp, full);
  }

  /** Só para desfazer uma gravação cujo registro no banco falhou (o arquivo nunca chegou a existir para o sistema). */
  async discard(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  read(key: string): ReadStream {
    return createReadStream(this.pathOf(key));
  }
}
