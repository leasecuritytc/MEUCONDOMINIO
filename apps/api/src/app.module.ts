import { Module } from '@nestjs/common';
import { AuditService } from './audit/audit.service';
import { DbService } from './db/db.service';
import { HealthController } from './health/health.controller';
import { AuthGuard } from './tenancy/auth.guard';
import { MeController } from './tenancy/me.controller';

@Module({
  controllers: [HealthController, MeController],
  providers: [DbService, AuditService, AuthGuard],
})
export class AppModule {}
