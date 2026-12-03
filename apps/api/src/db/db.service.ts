import { Injectable, OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { config } from '../config';
import type { RequestContext } from '../tenancy/request-context';

/**
 * Acesso ao banco SEMPRE como s3c_app (sujeito à RLS).
 * Toda consulta de negócio passa por withTenant, que define o tenant e o usuário
 * da transação. Sem isso a RLS não devolve nenhuma linha (falha fechada).
 * A única exceção é withPlatform (s3c_platform), restrita às rotas do superadmin.
 */
@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: config.databaseUrl(), max: 20 });
  private platformPool?: pg.Pool;

  async withTenant<T>(ctx: Pick<RequestContext, 'tenantId' | 'userId'>, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    return this.transaction(this.pool, fn, async (client) => {
      await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [ctx.tenantId, ctx.userId]);
    });
  }

  /** Transação como superadmin (BYPASSRLS). Só para /platform, depois de conferir superadmin + MFA. */
  async withPlatform<T>(fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    this.platformPool ??= new pg.Pool({ connectionString: config.platformDatabaseUrl(), max: 5 });
    return this.transaction(this.platformPool, fn);
  }

  private async transaction<T>(pool: pg.Pool, fn: (tx: pg.PoolClient) => Promise<T>, setup?: (c: pg.PoolClient) => Promise<void>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (setup) await setup(client);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Consultas sem tenant: apenas funções SECURITY DEFINER controladas (ex.: resolve_identity, health). */
  async queryWithoutTenant<R extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<pg.QueryResult<R>> {
    return this.pool.query<R>(sql, params);
  }

  /** Só para gravações isoladas em funções SECURITY DEFINER (ex.: auditoria global de conta). */
  rawPool(): pg.Pool {
    return this.pool;
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
    await this.platformPool?.end();
  }
}
