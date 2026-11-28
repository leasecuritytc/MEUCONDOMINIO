import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { config } from './config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { cors: { origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' } });
  const http = app.getHttpAdapter().getInstance();
  http.disable('x-powered-by');
  // IP real do cliente quando a API está atrás do web (BFF) ou do balanceador.
  http.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');
  await app.listen(config.port);
  console.log(`API S3C Condo ouvindo na porta ${config.port}`);
}

void bootstrap();
