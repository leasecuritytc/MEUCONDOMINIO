import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, type ReadStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { config } from '../config';

const KEY_RE = /^media\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm|part)$/;

export class TooLargeError extends Error {}

export interface Received {
  /** Chave temporária (.part): ainda não existe para o sistema. */
  tmpKey: string;
  id: string;
  size: number;
  sha256: string;
  head: Uint8Array;
}

/**
 * Pasta local das fotos e vídeos (volume do VPS, com backup). A API gera as chaves
 * (media/<condomínio>/<uuid>.<ext>); o nome original do arquivo nunca vira caminho.
 */
@Injectable()
export class MediaStorage {
  private root(): string {
    return resolve(config.mediaDir());
  }

  pathOf(key: string): string {
    if (!KEY_RE.test(key)) throw new Error('chave de mídia inválida');
    const root = this.root();
    const full = resolve(join(root, key));
    if (!full.startsWith(root + sep)) throw new Error('chave de mídia fora da pasta');
    return full;
  }

  /**
   * Recebe o corpo em fluxo, contando bytes e calculando o SHA-256. Passou do limite, para na hora
   * e apaga o parcial: o tamanho é conferido no que chega, não no cabeçalho.
   */
  async receive(tenantId: string, body: Readable, maxBytes: number): Promise<Received> {
    const id = randomUUID();
    const tmpKey = `media/${tenantId}/${id}.part`;
    const full = this.pathOf(tmpKey);
    await mkdir(dirname(full), { recursive: true, mode: 0o750 });
    const hash = createHash('sha256');
    const head = new Uint8Array(64);
    let size = 0;
    const out = createWriteStream(full, { mode: 0o640, flags: 'wx' });
    try {
      await new Promise<void>((ok, fail) => {
        out.on('error', fail);
        body.on('error', fail);
        body.on('aborted', () => fail(new Error('envio interrompido')));
        body.on('data', (chunk: Buffer) => {
          if (size < head.length) head.set(chunk.subarray(0, head.length - size), size);
          size += chunk.length;
          if (size > maxBytes) {
            body.pause();
            fail(new TooLargeError());
            return;
          }
          hash.update(chunk);
          if (!out.write(chunk)) {
            body.pause();
            out.once('drain', () => body.resume());
          }
        });
        body.on('end', () => out.end(ok));
      });
    } catch (err) {
      out.destroy();
      await rm(full, { force: true });
      throw err;
    }
    return { tmpKey, id, size, sha256: hash.digest('hex'), head: head.subarray(0, Math.min(size, head.length)) };
  }

  /** Torna definitivo (renomeia .part para a extensão do tipo real). */
  async commit(tmpKey: string, finalKey: string): Promise<void> {
    await rename(this.pathOf(tmpKey), this.pathOf(finalKey));
  }

  /** Só para desfazer um envio recusado ou cujo registro no banco falhou. */
  async discard(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  async size(key: string): Promise<number> {
    return (await stat(this.pathOf(key))).size;
  }

  read(key: string, range?: { start: number; end: number }): ReadStream {
    return createReadStream(this.pathOf(key), range);
  }
}
