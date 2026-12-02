/**
 * Dados de demonstração para o ambiente de teste (staging local). NUNCA em produção.
 *
 * Usa os serviços reais da API (mesmas regras, cifra de CPF, auditoria e Asaas em modo mock),
 * então o que aparece na tela é exatamente o que o sistema gravaria pelo uso normal.
 * Só os vínculos de login (usuário ↔ pessoa ↔ unidade) e os usuários extras vão direto por SQL,
 * como faz o seed de desenvolvimento (packages/db/seeds/dev.sql).
 *
 * Pré-requisitos: migrações aplicadas e `pnpm db:seed` (condomínios e usuários base).
 * Idempotente: se o condomínio de demonstração já tem estrutura, não faz nada.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import {
  assetInputSchema,
  contractInputSchema,
  catalogItemInputSchema,
  documentInputSchema,
  financeSettingsSchema,
  lgpdRequestInputSchema,
  maintenanceSettingsSchema,
  noticeInputSchema,
  occupancyInputSchema,
  periodInputSchema,
  petInputSchema,
  planInputSchema,
  platformAsaasConfigSchema,
  quoteInputSchema,
  serviceCompanyInputSchema,
  staffInputSchema,
  structureInputSchema,
  supplierInputSchema,
  ticketInputSchema,
  unitBulkSchema,
  vehicleInputSchema,
  workOrderInputSchema,
  type Role,
} from '@s3c/contracts';
import { AppModule } from '../app.module';
import { BillingService } from '../billing/billing.service';
import { FinanceService } from '../finance/finance.service';
import { LgpdService } from '../lgpd/lgpd.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { NoticesService } from '../notices/notices.service';
import { RegistryService } from '../registry/registry.service';
import { StaffService } from '../staff/staff.service';
import { TicketsService } from '../tickets/tickets.service';
import type { RequestContext } from '../tenancy/request-context';

// Casam com packages/db/seeds/dev.sql e infra/keycloak/s3c-users-0.json.
const TENANT = 'a0000000-0000-4000-8000-00000000000a';
const TENANT_CNPJ = '11222333000181';
const U = {
  superadmin: 'c0000000-0000-4000-8000-000000000001',
  sindica: 'c0000000-0000-4000-8000-000000000002',
  morador: 'c0000000-0000-4000-8000-000000000003',
  inquilina: 'c0000000-0000-4000-8000-000000000004',
  zelador: 'c0000000-0000-4000-8000-000000000005',
  prestador: 'c0000000-0000-4000-8000-000000000006',
};
/** CNPJ fictício (válido) da conta Asaas da SECURITY3C em modo mock. Trocar pelo real na aplicação. */
const S3C_DEMO_CNPJ = '31415926000171';

const ctx = (userId: string, roles: Role[], unitIds: string[] = []): RequestContext => ({
  userId,
  tenantId: TENANT,
  roles,
  unitIds,
  isPlatformAdmin: false,
  acr: 'aal2',
  sessionId: null,
  ip: '127.0.0.1',
  userAgent: 'seed-demo',
});
const actor = { userId: U.superadmin, ip: '127.0.0.1', userAgent: 'seed-demo', sessionId: null };

/** CPF válido e determinístico a partir de um número-base de 9 dígitos. */
function cpf(base: number): string {
  const d = String(base).padStart(9, '0').split('').map(Number);
  const dv = (arr: number[]) => {
    const s = arr.reduce((acc, n, i) => acc + n * (arr.length + 1 - i), 0);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  d.push(dv(d));
  d.push(dv(d));
  return d.join('');
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d;
};
const competence = (d: Date) => d.toISOString().slice(0, 7);

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    console.error('Seed de demonstração não pode rodar em produção.');
    process.exit(1);
  }
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) throw new Error('Defina DATABASE_ADMIN_URL');
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();

  try {
    const done = await admin.query('SELECT 1 FROM app.structures WHERE tenant_id = $1 LIMIT 1', [TENANT]);
    if (done.rowCount) {
      console.log('dados de demonstração já existem; nada a fazer (para recomeçar: docker compose down -v)');
      return;
    }

    // ---------- Usuários extras (logins de demonstração) ----------
    await admin.query(
      `INSERT INTO app.users (id, idp_subject, email, display_name) VALUES
         ($1, '0b6f1c1e-0000-4000-8000-000000000004', 'inquilina@s3c.local', 'Carla Inquilina'),
         ($2, '0b6f1c1e-0000-4000-8000-000000000005', 'zelador@s3c.local',   'Diego Zelador'),
         ($3, '0b6f1c1e-0000-4000-8000-000000000006', 'prestador@s3c.local', 'Elton Prestador')
       ON CONFLICT (id) DO NOTHING`,
      [U.inquilina, U.zelador, U.prestador],
    );
    await admin.query(
      `INSERT INTO app.memberships (tenant_id, user_id, roles, status) VALUES
         ($1, $2, '{tenant_resident}', 'active'), ($1, $3, '{concierge}', 'active'), ($1, $4, '{service_provider}', 'active')
       ON CONFLICT (tenant_id, user_id) DO NOTHING`,
      [TENANT, U.inquilina, U.zelador, U.prestador],
    );
    await admin.query(`UPDATE app.tenants SET trade_name = 'Jardim das Flores', concierge = 'own_staff', label_structure = 'Torre', label_unit = 'Apartamento' WHERE id = $1`, [TENANT]);

    const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
    const registry = app.get(RegistryService);
    const staff = app.get(StaffService);
    const notices = app.get(NoticesService);
    const tickets = app.get(TicketsService);
    const finance = app.get(FinanceService);
    const maintenance = app.get(MaintenanceService);
    const billing = app.get(BillingService);
    const lgpd = app.get(LgpdService);

    const sindica = ctx(U.sindica, ['syndic']);

    // ---------- M02 Cadastro: torres, unidades, moradores, veículos, pets ----------
    const towers: Record<string, string> = {};
    for (const [i, name] of ['Torre A', 'Torre B'].entries()) {
      towers[name] = (await registry.createStructure(sindica, structureInputSchema.parse({ kind: 'tower', name, sortOrder: i }))).id;
      await registry.bulkUnits(sindica, unitBulkSchema.parse({ mode: 'floors', structureId: towers[name], kind: 'apartment', floorFrom: 1, floorTo: 4, unitsPerFloor: 4, digits: 2 }));
    }
    const units = await registry.units(sindica, {});
    const unitId = (tower: string, code: string) => {
      const u = units.find((x) => x.structureId === towers[tower] && x.code === code);
      if (!u) throw new Error(`unidade ${tower} ${code} não encontrada`);
      return u.id;
    };

    let cpfBase = 123456700;
    const residents: { tower: string; code: string; name: string; relation: 'owner' | 'tenant' | 'dependent'; payer?: boolean; resident?: boolean; email?: string; userId?: string }[] = [
      { tower: 'Torre A', code: '101', name: 'Bruno Morador', relation: 'owner', payer: true, email: 'morador@s3c.local', userId: U.morador },
      { tower: 'Torre A', code: '101', name: 'Marina Morador', relation: 'dependent' },
      { tower: 'Torre A', code: '102', name: 'Fernanda Lima', relation: 'owner', payer: true, email: 'fernanda.lima@exemplo.com.br' },
      { tower: 'Torre A', code: '201', name: 'Roberto Souza', relation: 'owner', payer: true },
      { tower: 'Torre A', code: '304', name: 'Patrícia Gomes', relation: 'owner', payer: true },
      { tower: 'Torre B', code: '202', name: 'Henrique Alves', relation: 'owner', payer: false, resident: false },
      { tower: 'Torre B', code: '202', name: 'Carla Inquilina', relation: 'tenant', payer: true, email: 'inquilina@s3c.local', userId: U.inquilina },
      { tower: 'Torre B', code: '301', name: 'Juliana Costa', relation: 'owner', payer: true },
      { tower: 'Torre B', code: '404', name: 'Marcos Pereira', relation: 'owner', payer: true },
    ];
    for (const r of residents) {
      const uid = unitId(r.tower, r.code);
      const occ = await registry.addOccupancy(
        sindica,
        uid,
        occupancyInputSchema.parse({
          relation: r.relation,
          isFinancialResponsible: Boolean(r.payer),
          isResident: r.resident ?? true,
          person: { fullName: r.name, cpf: cpf(cpfBase++), email: r.email, phone: '11987654321' },
        }),
      );
      if (r.userId) {
        await admin.query('UPDATE app.people SET user_id = $1 WHERE id = $2', [r.userId, occ.personId]);
        await admin.query('UPDATE app.memberships SET unit_ids = ARRAY(SELECT DISTINCT x FROM unnest(unit_ids || $3::uuid[]) x) WHERE tenant_id = $1 AND user_id = $2', [TENANT, r.userId, [uid]]);
      }
    }
    // As demais unidades recebem um proprietário responsável financeiro (a emissão exige um por unidade).
    const first = ['Ana', 'Carlos', 'Beatriz', 'Daniel', 'Eduarda', 'Felipe', 'Gabriela', 'Igor', 'Larissa', 'Mateus', 'Natália', 'Otávio', 'Paula', 'Rafael', 'Sabrina', 'Tiago'];
    const last = ['Andrade', 'Barbosa', 'Cardoso', 'Duarte', 'Esteves', 'Freitas', 'Guimarães', 'Martins'];
    const withPayer = new Set(residents.filter((r) => r.payer).map((r) => unitId(r.tower, r.code)));
    let n = 0;
    for (const u of units) {
      if (withPayer.has(u.id)) continue;
      await registry.addOccupancy(
        sindica,
        u.id,
        occupancyInputSchema.parse({ relation: 'owner', isFinancialResponsible: true, person: { fullName: `${first[n % first.length]} ${last[n % last.length]}`, cpf: cpf(cpfBase++) } }),
      );
      n += 1;
    }
    const a101 = unitId('Torre A', '101');
    const b202 = unitId('Torre B', '202');
    await registry.addVehicle(sindica, a101, vehicleInputSchema.parse({ kind: 'car', plate: 'BRA2E19', brand: 'Fiat', model: 'Argo', color: 'Prata' }));
    await registry.addVehicle(sindica, b202, vehicleInputSchema.parse({ kind: 'motorcycle', plate: 'QWE1J23', brand: 'Honda', model: 'CG 160', color: 'Vermelha' }));
    await registry.addPet(sindica, a101, petInputSchema.parse({ name: 'Thor', species: 'dog', breed: 'Labrador', size: 'large' }));
    await registry.addPet(sindica, b202, petInputSchema.parse({ name: 'Mia', species: 'cat', size: 'small' }));

    // ---------- M02 Colaboradores e terceirizadas ----------
    const company = await staff.createCompany(
      sindica,
      serviceCompanyInputSchema.parse({ legalName: 'Brilho Limpeza e Conservação Ltda', cnpj: '45723174000110', serviceType: 'Limpeza', contractStart: iso(addDays(-180)), contactName: 'Sônia', contactPhone: '1133334444' }),
    );
    const weekdays = [{ weekdays: [1, 2, 3, 4, 5], startTime: '07:00', endTime: '16:00' }];
    const zeladorStaff = await staff.create(
      sindica,
      staffInputSchema.parse({ person: { fullName: 'Diego Zelador', cpf: cpf(cpfBase++), email: 'zelador@s3c.local' }, scope: 'tenant_staff', function: 'janitor', employmentType: 'clt', accessWindows: weekdays, validFrom: iso(addDays(-365)) }),
    );
    await admin.query('UPDATE app.people SET user_id = $1 WHERE id = $2', [U.zelador, zeladorStaff.personId]);
    await staff.create(
      sindica,
      staffInputSchema.parse({ person: { fullName: 'Lúcia Ramos', cpf: cpf(cpfBase++) }, scope: 'tenant_staff', function: 'cleaning', employmentType: 'outsourced', serviceCompanyId: company.id, accessWindows: weekdays, validFrom: iso(addDays(-90)) }),
    );
    await staff.create(
      sindica,
      staffInputSchema.parse({ person: { fullName: 'Rosa Diarista', cpf: cpf(cpfBase++) }, scope: 'unit_staff', unitId: a101, function: 'housekeeper', employmentType: 'freelancer', accessWindows: [{ weekdays: [2, 4], startTime: '08:00', endTime: '17:00' }], validFrom: iso(addDays(-30)) }),
    );

    // ---------- M03 Avisos ----------
    const publish = async (input: unknown, urgent = false) => {
      const { id } = await notices.create(sindica, noticeInputSchema.parse(input));
      await notices.publish(sindica, id, urgent ? 'URGENTE' : undefined);
      return id;
    };
    await publish({
      title: 'Assembleia geral ordinária em dezembro',
      bodyMarkdown: 'Convocamos todos os condôminos para a **assembleia geral ordinária**.\n\n- Prestação de contas\n- Previsão orçamentária\n- Eleição do conselho',
      category: 'assembly',
      priority: 'important',
      audience: [{ kind: 'all' }],
      requiresAck: true,
      pinned: true,
    });
    await publish({ title: 'Limpeza da caixa d’água', bodyMarkdown: 'A limpeza semestral da caixa d’água será na próxima terça, das 8h às 14h. Pode faltar água nesse período.', category: 'maintenance', audience: [{ kind: 'all' }] });
    await publish({ title: 'Regras para mudanças na Torre B', bodyMarkdown: 'Mudanças só de segunda a sábado, das 8h às 18h, com agendamento na portaria.', category: 'rule', audience: [{ kind: 'structures', structureIds: [towers['Torre B']] }] });
    await publish({ title: 'Portão da garagem em manutenção agora', bodyMarkdown: 'O portão da garagem da Torre A está travado. Use a entrada da Torre B até nova ordem.', category: 'security', priority: 'urgent', audience: [{ kind: 'all' }] }, true);
    await notices.create(sindica, noticeInputSchema.parse({ title: 'Festa de fim de ano (rascunho)', bodyMarkdown: 'Rascunho: confraternização no salão de festas. Data a confirmar com o conselho.', category: 'event', audience: [{ kind: 'all' }] }));

    // ---------- M04 Chamados ----------
    const bruno = ctx(U.morador, ['owner'], [a101]);
    const carla = ctx(U.inquilina, ['tenant_resident'], [b202]);
    const t1 = await tickets.create(bruno, ticketInputSchema.parse({ type: 'incident', category: 'Elevador', title: 'Elevador social da Torre A parando entre andares', description: 'Desde ontem o elevador social trava entre o 2º e o 3º andar e só volta depois de alguns minutos.' }));
    const t1Id = t1.id;
    await tickets.triage(sindica, t1Id, { decision: 'accept', priority: 'high' });
    await tickets.postMessage(sindica, t1Id, 'Obrigado pelo aviso. A empresa do elevador foi chamada e deve vir amanhã cedo.', 'reporter');
    await tickets.create(bruno, ticketInputSchema.parse({ type: 'complaint_neighbor', category: 'Barulho', title: 'Barulho depois das 22h', description: 'Música alta vinda do apartamento acima depois das 22h em dias de semana.', respondentUnitId: b202 }));
    await tickets.create(bruno, ticketInputSchema.parse({ type: 'suggestion', category: 'Melhoria', title: 'Bicicletário coberto', description: 'Sugiro cobrir o bicicletário da garagem para proteger as bicicletas da chuva.', anonymous: true }));
    const t4 = await tickets.create(carla, ticketInputSchema.parse({ type: 'request', category: 'Mudança', title: 'Agendar mudança no sábado', description: 'Gostaria de agendar uma mudança no próximo sábado pela manhã, das 8h às 12h.' }));
    await tickets.triage(sindica, t4.id, { decision: 'accept', priority: 'low' });
    await tickets.changeStatus(sindica, t4.id, 'resolved', 'Mudança agendada com a portaria.');

    // ---------- M05 Financeiro (Asaas em modo mock) ----------
    await finance.saveSettings(sindica, financeSettingsSchema.parse({ dueDay: 10, fineBp: 200, interestBp: 100, discountBp: 500, discountDays: 5 }));
    await finance.connect(sindica, { mode: 'mock', apiKey: `mock_${TENANT_CNPJ}` });
    const due = addDays(10);
    const period = await finance.createPeriod(
      sindica,
      periodInputSchema.parse({ competence: competence(due), description: `Taxa condominial ${competence(due)}`, kind: 'ordinary', method: 'equal', totalCents: 32 * 65_000, dueDate: iso(due) }),
    );
    await finance.approve(sindica, period.id);
    await finance.issue(sindica, period.id);
    const charges = await finance.charges(sindica, { periodId: period.id });
    const paid = charges.find((c) => c.unitId === unitId('Torre A', '102'));
    if (paid) await finance.markPaidManually(sindica, paid.id, 'Pagamento em dinheiro na administração (demonstração)');

    // ---------- M06 Manutenção ----------
    await maintenance.saveSettings(sindica, maintenanceSettingsSchema.parse({ quoteThresholdCents: 200_000, minQuotes: 2, councilThresholdCents: 1_000_000, assemblyCeilingCents: 5_000_000 }));
    const elev = await maintenance.createSupplier(sindica, supplierInputSchema.parse({ kind: 'company', name: 'Elevadores Sobe e Desce Ltda', document: '27865757000102', specialties: ['Elevadores'], email: 'contato@sobedesce.exemplo', phone: '1140041234' }));
    const eletr = await maintenance.createSupplier(sindica, supplierInputSchema.parse({ kind: 'company', name: 'Faísca Elétrica e Portões', document: '11222333000262', specialties: ['Elétrica', 'Portões'] }));
    const elevator = await maintenance.createAsset(sindica, assetInputSchema.parse({ name: 'Elevador social Torre A', category: 'elevator', location: 'Torre A', publicVisible: true, defaultSupplierId: elev.id }));
    const gate = await maintenance.createAsset(sindica, assetInputSchema.parse({ name: 'Portão da garagem', category: 'gate', location: 'Garagem', publicVisible: true, defaultSupplierId: eletr.id }));
    await maintenance.createAsset(sindica, assetInputSchema.parse({ name: 'Bombas de recalque', category: 'pump', location: 'Casa de máquinas' }));
    await maintenance.createPlan(sindica, planInputSchema.parse({ assetId: elevator.id, title: 'Manutenção mensal do elevador', intervalUnit: 'month', intervalCount: 1, nextDue: iso(addDays(12)), supplierId: elev.id, checklist: ['Freios e cabos', 'Portas e sensores', 'Casa de máquinas'] }));
    await maintenance.createPlan(sindica, planInputSchema.parse({ assetId: gate.id, title: 'Revisão do portão automático', intervalUnit: 'month', intervalCount: 3, nextDue: iso(addDays(5)), supplierId: eletr.id, checklist: ['Motor e trilhos', 'Sensores de segurança'] }));
    await maintenance.createDocument(sindica, documentInputSchema.parse({ kind: 'avcb', title: 'AVCB do Corpo de Bombeiros', issuedAt: iso(addDays(-340)), expiresAt: iso(addDays(25)) }));

    // OS corretiva vinda do chamado do elevador, com duas cotações (acima do limite de cotação).
    const wo1 = await maintenance.create(sindica, workOrderInputSchema.parse({ origin: 'corrective', title: 'Elevador social parando entre andares', description: 'Aberta a partir do chamado do morador.', priority: 'high', assetId: elevator.id, ticketId: t1Id }));
    await maintenance.addQuote(sindica, wo1.id, quoteInputSchema.parse({ supplierId: elev.id, amountCents: 380_000, deadlineDays: 3, validUntil: iso(addDays(15)) }));
    await maintenance.addQuote(sindica, wo1.id, quoteInputSchema.parse({ supplierId: eletr.id, amountCents: 450_000, deadlineDays: 5, validUntil: iso(addDays(15)) }));

    // OS do portão atribuída ao prestador (ele vê só as OS dele, sem valores).
    const wo2 = await maintenance.create(sindica, workOrderInputSchema.parse({ origin: 'corrective', title: 'Portão da garagem travando', priority: 'medium', assetId: gate.id, supplierId: eletr.id, estimatedCents: 50_000, publicNotice: true }));
    await maintenance.submit(sindica, wo2.id, 50_000);
    await maintenance.approve(sindica, wo2.id, { note: null });
    await maintenance.schedule(sindica, wo2.id, { supplierId: eletr.id, scheduledFor: addDays(1).toISOString() });
    await maintenance.assign(sindica, wo2.id, U.prestador);

    // OS de melhoria atribuída ao zelador.
    const wo3 = await maintenance.create(sindica, workOrderInputSchema.parse({ origin: 'improvement', title: 'Trocar lâmpadas do hall da Torre B', priority: 'low', estimatedCents: 15_000 }));
    await maintenance.submit(sindica, wo3.id, 15_000);
    await maintenance.approve(sindica, wo3.id, { note: null });
    // Agendada: a lista "Minhas OS" só mostra OS a partir de agendada (OS aprovada e atribuída não aparece; ver PROBLEMAS).
    await maintenance.schedule(sindica, wo3.id, { supplierId: eletr.id, scheduledFor: addDays(2).toISOString() });
    await maintenance.assign(sindica, wo3.id, U.zelador);

    // ---------- M13 Billing da plataforma (conta SECURITY3C em modo mock) ----------
    await billing.saveAsaasConfig(actor, platformAsaasConfigSchema.parse({ environment: 'mock', apiKey: `mock_${S3C_DEMO_CNPJ}`, accountCnpj: S3C_DEMO_CNPJ }));
    await billing.createCatalogItem(actor, catalogItemInputSchema.parse({ code: 'plano_essencial', kind: 'plan', name: 'Plano Essencial (por unidade)', unitPriceCents: 590, floorCents: 29_900 }));
    await billing.createCatalogItem(actor, catalogItemInputSchema.parse({ code: 'addon_whatsapp', kind: 'addon_metered', name: 'Avisos por WhatsApp', unitPriceCents: 4_900, includedQty: 500, overageCents: 15, meter: 'whatsapp_conversation' }));
    await billing.newContract(
      actor,
      TENANT,
      contractInputSchema.parse({ startsOn: iso(new Date()), unitsContracted: 120, billingDay: 10, trialDays: 30, items: [{ code: 'plano_essencial', qty: 120 }], note: 'Contrato de demonstração' }),
    );

    // ---------- M14 LGPD ----------
    await lgpd.open(bruno, lgpdRequestInputSchema.parse({ kind: 'access', description: 'Quero saber quais dados pessoais meus o condomínio guarda.' }));

    await app.close();
    console.log('dados de demonstração aplicados: Residencial Jardim das Flores (32 unidades, moradores, avisos, chamados, cobranças mock, manutenção, contrato)');
  } finally {
    await admin.end();
  }
}

main().catch((err) => {
  console.error('falha no seed de demonstração:', err);
  process.exit(1);
});
