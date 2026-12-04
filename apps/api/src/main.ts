import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { config } from './config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { cors: { origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' } });
  // Corpo JSON até 8 MB: a importação envia até 5.000 linhas de planilha já lidas no navegador.
  app.useBodyParser('json', { limit: '8mb' });
  // Anexos da ficha do imóvel chegam como bytes crus (até 15 MB); o tipo real é conferido pelos primeiros bytes.
  app.useBodyParser('raw', { limit: '16mb', type: 'application/octet-stream' });
  const http = app.getHttpAdapter().getInstance();
  http.disable('x-powered-by');
  // IP real do cliente quando a API está atrás do web (BFF) ou do balanceador.
  http.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');
  await app.listen(config.port);
  console.log(`API MEUCONDOMINIO ouvindo na porta ${config.port}`);
}

void bootstrap();
