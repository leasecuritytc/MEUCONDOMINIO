import { Module } from '@nestjs/common';
import { AuditService } from './audit/audit.service';
import { DbService } from './db/db.service';
import { HealthController } from './health/health.controller';
import { KeycloakAdminService } from './identity/keycloak-admin.service';
import { SessionsController } from './identity/sessions.controller';
import { InvitationsController, PublicInvitationsController } from './invitations/invitations.controller';
import { InvitationsService } from './invitations/invitations.service';
import { PlatformController } from './platform/platform.controller';
import { RegistryController } from './registry/registry.controller';
import { RegistryImportService } from './registry/import.service';
import { RegistryService } from './registry/registry.service';
import { StaffController } from './staff/staff.controller';
import { StaffService } from './staff/staff.service';
import { AuthGuard } from './tenancy/auth.guard';
import { MeController } from './tenancy/me.controller';

@Module({
  controllers: [HealthController, MeController, SessionsController, InvitationsController, PublicInvitationsController, PlatformController, RegistryController, StaffController],
  providers: [DbService, AuditService, AuthGuard, KeycloakAdminService, InvitationsService, RegistryService, RegistryImportService, StaffService],
})
export class AppModule {}
