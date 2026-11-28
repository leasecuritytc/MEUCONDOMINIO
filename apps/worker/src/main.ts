import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { QUEUES } from './queues';

const connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', { maxRetriesPerRequest: null });

// Processadores serão implementados por módulo (sprints S5, S7, S10, S11).
const workers = Object.values(QUEUES).map(
  (name) =>
    new Worker(
      name,
      async (job) => {
        console.log(`[${name}] job ${job.id} (${job.name}) recebido; processador ainda não implementado`);
      },
      { connection, concurrency: 5 },
    ),
);

async function shutdown(): Promise<void> {
  await Promise.all(workers.map((w) => w.close()));
  await connection.quit();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
console.log(`Worker ouvindo filas: ${Object.values(QUEUES).join(', ')}`);
