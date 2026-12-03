import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import {
  directoryOptInSchema,
  householdInputSchema,
  petInputSchema,
  staffInputSchema,
  staffReasonSchema,
  tenantProfileSchema,
  vehicleInputSchema,
} from '@s3c/contracts';
import { BadRequestException } from '@nestjs/common';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { HouseholdService } from './household.service';
import { MyUnitService } from './my-unit.service';

const uuid = new ParseUUIDPipe();

/** Perfil do contratante, composição do lar, recadastramento e painel (gestão). */
@Controller()
@UseGuards(AuthGuard)
export class HouseholdController {
  constructor(private readonly svc: HouseholdService) {}

  @Get('tenant/profile')
  @RequirePermission('tenant.read')
  profile(@Ctx() ctx: RequestContext) {
    return this.svc.profile(ctx);
  }

  @Patch('tenant/profile')
  @HttpCode(204)
  @RequirePermission('tenant.update')
  updateProfile(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.updateProfile(ctx, parseBody(tenantProfileSchema, body));
  }

  @Get('registry/dashboard')
  @RequirePermission('people.read')
  dashboard(@Ctx() ctx: RequestContext) {
    return this.svc.dashboard(ctx);
  }

  @Get('registry/units/:id/household')
  @RequirePermission('people.read')
  household(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.household(ctx, id);
  }

  @Patch('registry/units/:id/household')
  @RequirePermission('people.write')
  setHousehold(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.setHousehold(ctx, id, parseBody(householdInputSchema, body));
  }

  @Post('registry/units/:id/review-request')
  @HttpCode(204)
  @RequirePermission('people.write')
  async reviewOne(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    await this.svc.requestReview(ctx, id);
  }

  @Post('registry/review-request')
  @HttpCode(200)
  @RequirePermission('people.write')
  reviewAll(@Ctx() ctx: RequestContext) {
    return this.svc.requestReview(ctx, null);
  }
}

/** "Minha unidade": titulares (proprietário e inquilino) cuidam só da própria unidade. */
@Controller('me')
@UseGuards(AuthGuard)
export class MyUnitController {
  constructor(private readonly svc: MyUnitService) {}

  @Get('units')
  @RequirePermission('own_unit.read')
  units(@Ctx() ctx: RequestContext) {
    return this.svc.units(ctx);
  }

  @Get('units/:id')
  @RequirePermission('own_unit.read')
  detail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.detail(ctx, id);
  }

  @Patch('units/:id/household')
  @RequirePermission('own_unit.write')
  household(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.setHousehold(ctx, id, parseBody(householdInputSchema, body));
  }

  @Post('units/:id/confirm-review')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  confirmReview(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.confirmReview(ctx, id);
  }

  // Veículos
  @Post('units/:id/vehicles')
  @RequirePermission('own_unit.write')
  addVehicle(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.addVehicle(ctx, id, parseBody(vehicleInputSchema, body));
  }

  @Patch('units/:id/vehicles/:itemId')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  updateVehicle(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('itemId', uuid) itemId: string, @Body() body: unknown) {
    return this.svc.updateVehicle(ctx, id, itemId, parseBody(vehicleInputSchema, body));
  }

  @Post('units/:id/vehicles/:itemId/end')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  endVehicle(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('itemId', uuid) itemId: string, @Body() body: unknown) {
    return this.svc.endVehicle(ctx, id, itemId, parseBody(staffReasonSchema, body).reason);
  }

  // Pets
  @Post('units/:id/pets')
  @RequirePermission('own_unit.write')
  addPet(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.addPet(ctx, id, parseBody(petInputSchema, body));
  }

  @Patch('units/:id/pets/:itemId')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  updatePet(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('itemId', uuid) itemId: string, @Body() body: unknown) {
    return this.svc.updatePet(ctx, id, itemId, parseBody(petInputSchema, body));
  }

  @Post('units/:id/pets/:itemId/end')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  endPet(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('itemId', uuid) itemId: string, @Body() body: unknown) {
    return this.svc.endPet(ctx, id, itemId, parseBody(staffReasonSchema, body).reason);
  }

  // Colaboradores da unidade (doméstica, babá, cuidador…)
  @Post('units/:id/staff')
  @RequirePermission('own_unit.write')
  addStaff(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    // Escopo e unidade vêm da rota; só pessoa nova (nunca ligar alguém de outro lar) e sem empresa terceirizada.
    const raw = { ...(typeof body === 'object' && body ? body : {}), scope: 'unit_staff', unitId: id, serviceCompanyId: null, personId: undefined };
    const parsed = parseBody(staffInputSchema, raw);
    if (parsed.employmentType === 'outsourced') {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Escolha outro tipo de contratação', fields: { employmentType: 'Terceirizadas são cadastradas pela administração' } });
    }
    return this.svc.addStaff(ctx, id, parsed);
  }

  @Get('units/:id/staff/:staffId')
  @RequirePermission('own_unit.read')
  staffDetail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('staffId', uuid) staffId: string) {
    return this.svc.staffDetail(ctx, id, staffId);
  }

  @Post('units/:id/staff/:staffId/suspend')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  suspendStaff(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('staffId', uuid) staffId: string, @Body() body: unknown) {
    return this.svc.staffStatus(ctx, id, staffId, 'suspend', parseBody(staffReasonSchema, body).reason);
  }

  @Post('units/:id/staff/:staffId/reactivate')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  reactivateStaff(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('staffId', uuid) staffId: string) {
    return this.svc.staffStatus(ctx, id, staffId, 'reactivate');
  }

  @Post('units/:id/staff/:staffId/end')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  endStaff(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Param('staffId', uuid) staffId: string, @Body() body: unknown) {
    return this.svc.staffStatus(ctx, id, staffId, 'end', parseBody(staffReasonSchema, body).reason);
  }

  // Perfil
  @Get('profile')
  @RequirePermission('own_unit.read')
  profile(@Ctx() ctx: RequestContext) {
    return this.svc.profile(ctx);
  }

  @Patch('directory-opt-in')
  @HttpCode(204)
  @RequirePermission('own_unit.write')
  optIn(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.setDirectoryOptIn(ctx, parseBody(directoryOptInSchema, body).optIn);
  }
}
