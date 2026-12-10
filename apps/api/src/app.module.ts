import { Module } from '@nestjs/common';
import { AuditService } from './audit/audit.service';
import { DbService } from './db/db.service';
import { HealthController } from './health/health.controller';
import { KeycloakAdminService } from './identity/keycloak-admin.service';
import { SessionsController } from './identity/sessions.controller';
import { InvitationsController, PublicInvitationsController } from './invitations/invitations.controller';
import { InvitationsService } from './invitations/invitations.service';
import { PlatformAdminsController } from './platform/admins.controller';
import { PlatformAdminsService } from './platform/admins.service';
import { PlatformController } from './platform/platform.controller';
import { PlatformReportsController, ReportRequestsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { RegistryController } from './registry/registry.controller';
import { RegistryImportService } from './registry/import.service';
import { RegistryService } from './registry/registry.service';
import { HouseholdController, MyUnitController } from './household/household.controller';
import { HouseholdService } from './household/household.service';
import { MyUnitService } from './household/my-unit.service';
import { ChannelsService } from './notices/channels.service';
import { NoticesController } from './notices/notices.controller';
import { NoticesService } from './notices/notices.service';
import { AsaasWebhookController, FinanceController } from './finance/finance.controller';
import { FinanceService } from './finance/finance.service';
import { PlatformAsaasWebhookController, PlatformBillingController, PlatformCommissionsController, SubscriptionController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { IncidentsController, LgpdController, PlatformAuditController, PlatformIncidentsController } from './lgpd/lgpd.controller';
import { CommissionsService } from './billing/commissions.service';
import { NfseService } from './billing/nfse.service';
import { IncidentsService } from './lgpd/incidents.service';
import { LgpdService } from './lgpd/lgpd.service';
import { MaintenanceController } from './maintenance/maintenance.controller';
import { MaintenanceService } from './maintenance/maintenance.service';
import { TicketsController } from './tickets/tickets.controller';
import { TicketsService } from './tickets/tickets.service';
import { StaffController } from './staff/staff.controller';
import { StaffService } from './staff/staff.service';
import { AuthGuard } from './tenancy/auth.guard';
import { MeController } from './tenancy/me.controller';
import { SupportController } from './support/support.controller';
import { PlatformIntakesController, PublicIntakesController } from './intake/intake.controller';
import { IntakeService } from './intake/intake.service';
import { IntakeStorage } from './intake/intake.storage';
import { PlatformResidentSignupController, PublicResidentSignupController, ResidentsController } from './residents/residents.controller';
import { ResidentsService } from './residents/residents.service';
import { MediaController } from './media/media.controller';
import { MediaService } from './media/media.service';
import { MediaStorage } from './media/media.storage';
import { BrandingController, PlatformBrandingController } from './branding/branding.controller';
import { BrandingService } from './branding/branding.service';

@Module({
  controllers: [HealthController, MeController, SessionsController, InvitationsController, PublicInvitationsController, PlatformController, RegistryController, StaffController, HouseholdController, MyUnitController, NoticesController, TicketsController, FinanceController, AsaasWebhookController, MaintenanceController, PlatformBillingController, SubscriptionController, PlatformCommissionsController, PlatformAsaasWebhookController, LgpdController, PlatformAuditController, IncidentsController, PlatformIncidentsController, PlatformIntakesController, PublicIntakesController, ResidentsController, PlatformResidentSignupController, PublicResidentSignupController, PlatformAdminsController, ReportRequestsController, PlatformReportsController, MediaController, SupportController, BrandingController, PlatformBrandingController],
  providers: [DbService, AuditService, AuthGuard, KeycloakAdminService, InvitationsService, RegistryService, RegistryImportService, StaffService, HouseholdService, MyUnitService, NoticesService, TicketsService, FinanceService, MaintenanceService, BillingService, LgpdService, ChannelsService, IncidentsService, NfseService, CommissionsService, IntakeService, IntakeStorage, ResidentsService, PlatformAdminsService, ReportsService, MediaService, MediaStorage, BrandingService],
})
export class AppModule {}
