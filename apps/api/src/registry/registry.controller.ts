import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  endRecordSchema,
  importRequestSchema,
  occupancyInputSchema,
  personInputSchema,
  petInputSchema,
  structureInputSchema,
  unitBulkSchema,
  unitInputSchema,
  vehicleInputSchema,
} from '@s3c/contracts';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { RegistryImportService } from './import.service';
import { RegistryService } from './registry.service';

const uuid = new ParseUUIDPipe();
const optionalUuid = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

/** Cadastro do condomínio (M02). Escritas exigem structure.write ou people.write; tudo é auditado. */
@Controller('registry')
@UseGuards(AuthGuard)
export class RegistryController {
  constructor(
    private readonly svc: RegistryService,
    private readonly importer: RegistryImportService,
  ) {}

  // Importação de planilha (E2.4): prévia sem gravar e gravação com o mesmo cálculo.
  @Post('import/preview')
  @HttpCode(200)
  @RequirePermission('structure.write')
  importPreview(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.importer.preview(ctx, parseBody(importRequestSchema, body));
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermission('structure.write')
  importApply(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.importer.apply(ctx, parseBody(importRequestSchema, body));
  }

  // Estrutura
  @Get('structures')
  @RequirePermission('structure.read')
  structures(@Ctx() ctx: RequestContext) {
    return this.svc.structures(ctx);
  }

  @Post('structures')
  @RequirePermission('structure.write')
  createStructure(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createStructure(ctx, parseBody(structureInputSchema, body));
  }

  @Patch('structures/:id')
  @HttpCode(204)
  @RequirePermission('structure.write')
  updateStructure(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.updateStructure(ctx, id, parseBody(structureInputSchema, body));
  }

  @Post('structures/:id/end')
  @HttpCode(204)
  @RequirePermission('structure.write')
  endStructure(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endStructure(ctx, id, parseBody(endRecordSchema, body));
  }

  // Unidades
  @Get('units')
  @RequirePermission('structure.read')
  units(@Ctx() ctx: RequestContext, @Query('structureId') structureId?: string, @Query('q') q?: string, @Query('encerradas') ended?: string) {
    return this.svc.units(ctx, { structureId: optionalUuid(structureId), search: q, includeEnded: ended === '1' });
  }

  @Post('units')
  @RequirePermission('structure.write')
  createUnit(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createUnit(ctx, parseBody(unitInputSchema, body));
  }

  @Post('units/bulk')
  @RequirePermission('structure.write')
  bulk(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.bulkUnits(ctx, parseBody(unitBulkSchema, body));
  }

  @Get('units/:id')
  @RequirePermission('people.read')
  unit(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Query('historico') history?: string) {
    return this.svc.unit(ctx, id, history === '1');
  }

  @Patch('units/:id')
  @HttpCode(204)
  @RequirePermission('structure.write')
  updateUnit(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.updateUnit(ctx, id, parseBody(unitInputSchema, body));
  }

  @Post('units/:id/end')
  @HttpCode(204)
  @RequirePermission('structure.write')
  endUnit(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endUnit(ctx, id, parseBody(endRecordSchema, body));
  }

  // Pessoas e vínculos
  @Get('people')
  @RequirePermission('people.read')
  people(@Ctx() ctx: RequestContext, @Query('q') q?: string) {
    return this.svc.people(ctx, q);
  }

  @Post('people')
  @RequirePermission('people.write')
  createPerson(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createPerson(ctx, parseBody(personInputSchema, body));
  }

  @Patch('people/:id')
  @HttpCode(204)
  @RequirePermission('people.write')
  updatePerson(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.updatePerson(ctx, id, parseBody(personInputSchema, body));
  }

  @Post('units/:id/occupancies')
  @RequirePermission('people.write')
  addOccupancy(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.addOccupancy(ctx, id, parseBody(occupancyInputSchema, body));
  }

  @Post('occupancies/:id/end')
  @HttpCode(204)
  @RequirePermission('people.write')
  endOccupancy(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endOccupancy(ctx, id, parseBody(endRecordSchema, body));
  }

  @Post('occupancies/:id/financial-responsible')
  @HttpCode(204)
  @RequirePermission('people.write')
  setPayer(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.setFinancialResponsible(ctx, id);
  }

  // Veículos
  @Post('units/:id/vehicles')
  @RequirePermission('people.write')
  addVehicle(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.addVehicle(ctx, id, parseBody(vehicleInputSchema, body));
  }

  @Patch('vehicles/:id')
  @HttpCode(204)
  @RequirePermission('people.write')
  updateVehicle(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.updateVehicle(ctx, id, parseBody(vehicleInputSchema, body));
  }

  @Post('vehicles/:id/end')
  @HttpCode(204)
  @RequirePermission('people.write')
  endVehicle(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endItem(ctx, 'vehicles', id, parseBody(endRecordSchema, body));
  }

  // Pets
  @Post('units/:id/pets')
  @RequirePermission('people.write')
  addPet(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.addPet(ctx, id, parseBody(petInputSchema, body));
  }

  @Patch('pets/:id')
  @HttpCode(204)
  @RequirePermission('people.write')
  updatePet(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.updatePet(ctx, id, parseBody(petInputSchema, body));
  }

  @Post('pets/:id/end')
  @HttpCode(204)
  @RequirePermission('people.write')
  endPet(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endItem(ctx, 'pets', id, parseBody(endRecordSchema, body));
  }
}
