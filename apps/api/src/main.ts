import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { config } from './config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { cors: { origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' } });
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  await app.listen(config.port);
  console.log(`API S3C Condo ouvindo na porta ${config.port}`);
}

void bootstrap();
