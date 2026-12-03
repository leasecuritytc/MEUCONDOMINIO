import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  can,
  inferStructureKind,
  maskCPF,
  parseImportTable,
  personKey,
  unitKey,
  type ImportAction,
  type ImportReport,
  type ImportRequest,
  type ImportRowParsed,
  type ImportRowResult,
  type PersonInput,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { cpfHash } from '../common/crypto';
import { encryptPII } from '../common/pii';
import { DbService } from '../db/db.service';
import type { RequestContext } from '../tenancy/request-context';
import { mapPgError } from './registry.service';

const SEP = '\u0000';
const today = () => new Date().toISOString().slice(0, 10);

interface StructurePlan {
  key: string;
  parentKey: string | null;
  name: string;
  depth: number;
  id: string | null;
  /** Fixado na resolução: o id é preenchido na gravação, isNew não muda. */
  isNew: boolean;
}
interface UnitPlan {
  key: string;
  structureKey: string | null;
  row: ImportRowParsed;
  id: string | null;
  isNew: boolean;
  payerPersonId: string | null;
}
interface PersonPlan {
  key: string;
  input: PersonInput;
  id: string | null;
  isNew: boolean;
}
interface RowPlan {
  row: ImportRowParsed;
  structureKeys: string[];
  unit: UnitPlan | null;
  person: PersonPlan | null;
  occupancy: ImportAction;
}

/**
 * Importação de planilha do cadastro (E2.4).
 * A prévia e a gravação usam o mesmo cálculo; a gravação roda numa transação só,
 * com trava por condomínio. Idempotente: unidade por (estrutura, código), pessoa por CPF,
 * e-mail ou nome dentro da unidade, vínculo por (unidade, pessoa, tipo). Dados existentes não são alterados.
 */
@Injectable()
export class RegistryImportService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  preview(ctx: RequestContext, req: ImportRequest): Promise<ImportReport> {
    return this.run(ctx, req, false);
  }

  apply(ctx: RequestContext, req: ImportRequest): Promise<ImportReport> {
    return this.run(ctx, req, true);
  }

  private async run(ctx: RequestContext, req: ImportRequest, write: boolean): Promise<ImportReport> {
    if (!can(ctx.roles, 'people.write')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Sem permissão para cadastrar pessoas' });
    const parsed = parseImportTable(req.header, req.rows);
    try {
      return await this.db.withTenant(ctx, async (tx) => {
        // Duas importações simultâneas no mesmo condomínio esperam uma pela outra.
        if (write) await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`registry-import:${ctx.tenantId}`]);
        const { plans, structureByKey } = parsed.fileErrors.length ? { plans: [], structureByKey: new Map<string, StructurePlan>() } : await this.resolve(tx, parsed.rows);
        const valid = plans.filter((p) => p.row.errors.length === 0);
        const invalid = plans.length - valid.length;

        const structures = new Map<string, StructurePlan>();
        const units = new Map<string, UnitPlan>();
        const people = new Map<string, PersonPlan>();
        let occCreate = 0;
        let occExisting = 0;
        for (const p of valid) {
          for (const s of p.structureKeys) structures.set(s, structureByKey.get(s)!);
          if (p.unit) units.set(p.unit.key, p.unit);
          if (p.person) people.set(p.person.key, p.person);
          if (p.occupancy === 'create') occCreate++;
          if (p.occupancy === 'existing') occExisting++;
        }
        const newStructures = [...structures.values()].filter((s) => s.isNew);
        const newUnits = [...units.values()].filter((u) => u.isNew);
        const newPeople = [...people.values()].filter((u) => u.isNew);

        const canWrite = write && parsed.fileErrors.length === 0 && valid.length > 0 && (req.mode === 'valid_only' || invalid === 0);
        if (canWrite) await this.write(tx, ctx, { structureByKey, newStructures, newUnits, newPeople, rows: valid });

        const counts = await tx.query<{ active: string; contracted: number }>(
          'SELECT (SELECT count(*) FROM app.units WHERE ended_at IS NULL) AS active, (SELECT contracted_units FROM app.tenants) AS contracted',
        );
        const totals = {
          rows: req.rows.length,
          valid: valid.length,
          invalid,
          structuresCreated: newStructures.length,
          unitsCreated: newUnits.length,
          unitsExisting: units.size - newUnits.length,
          peopleCreated: newPeople.length,
          peopleExisting: people.size - newPeople.length,
          occupanciesCreated: occCreate,
          occupanciesExisting: occExisting,
        };
        if (canWrite) {
          await this.audit.record(tx, ctx, {
            action: 'registry.import',
            resource: { type: 'import', id: null },
            outcome: 'success',
            diff: { after: { mode: req.mode, fileName: req.fileName ?? null, ...totals } },
          });
        }
        return {
          mode: req.mode,
          applied: canWrite,
          fileErrors: parsed.fileErrors,
          ignoredColumns: parsed.mapping.ignored,
          totals,
          rows: plans.map((p) => rowResult(p, structureByKey)),
          activeUnits: Number(counts.rows[0]!.active),
          contractedUnits: counts.rows[0]!.contracted,
        };
      });
    } catch (err) {
      mapPgError(err);
    }
  }

  /** Resolve cada linha contra o banco: o que já existe e o que seria criado. */
  private async resolve(tx: pg.PoolClient, rows: ImportRowParsed[]): Promise<{ plans: RowPlan[]; structureByKey: Map<string, StructurePlan> }> {
    // Estruturas ativas indexadas pelo caminho completo (sem diferença de maiúsculas).
    const st = await tx.query<{ id: string; parent_id: string | null; name: string }>('SELECT id, parent_id, name FROM app.structures WHERE ended_at IS NULL');
    const byId = new Map(st.rows.map((r) => [r.id, r]));
    const pathOf = (id: string): string[] => {
      const out: string[] = [];
      for (let cur = byId.get(id); cur && out.length < 5; cur = cur.parent_id ? byId.get(cur.parent_id) : undefined) out.unshift(cur.name.toLowerCase());
      return out;
    };
    const structures = new Map<string, StructurePlan>();
    for (const r of st.rows) {
      const path = pathOf(r.id);
      const key = path.join(SEP);
      structures.set(key, { key, parentKey: path.length > 1 ? path.slice(0, -1).join(SEP) : null, name: r.name, depth: path.length, id: r.id, isNew: false });
    }

    // Unidades ativas: chave (id da estrutura, código) e responsável financeiro atual.
    const un = await tx.query<{ id: string; structure_id: string | null; code: string; payer: string | null }>(
      `SELECT u.id, u.structure_id, lower(u.code) AS code,
              (SELECT o.person_id FROM app.occupancies o WHERE o.unit_id = u.id AND o.is_financial_responsible AND o.ends_on IS NULL) AS payer
       FROM app.units u WHERE u.ended_at IS NULL`,
    );
    const unitsDb = new Map(un.rows.map((u) => [`${u.structure_id ?? ''}${SEP}${u.code}`, u]));

    // Pessoas candidatas por CPF (hash) e e-mail.
    const hashes = new Set<string>();
    const emails = new Set<string>();
    for (const r of rows) {
      if (r.person?.cpf) hashes.add(cpfHash(r.person.cpf));
      if (r.person?.email) emails.add(r.person.email);
    }
    const pp = await tx.query<{ id: string; cpf_hash: string | null; email: string | null }>(
      'SELECT id, cpf_hash, email FROM app.people WHERE ended_at IS NULL AND (cpf_hash = ANY($1) OR email = ANY($2))',
      [[...hashes], [...emails]],
    );
    const byCpf = new Map(pp.rows.filter((p) => p.cpf_hash).map((p) => [p.cpf_hash!, p]));
    const byEmail = new Map<string, (typeof pp.rows)[number]>();
    for (const p of pp.rows) if (p.email && !byEmail.has(p.email)) byEmail.set(p.email, p);

    // Vínculos ativos das unidades existentes (idempotência e pessoa sem CPF/e-mail).
    const oc = await tx.query<{ unit_id: string; person_id: string; relation: string; name: string }>(
      `SELECT o.unit_id, o.person_id, o.relation, lower(p.full_name) AS name
       FROM app.occupancies o JOIN app.people p ON p.id = o.person_id WHERE o.ends_on IS NULL`,
    );
    const activeLinks = new Set(oc.rows.map((o) => `${o.unit_id}${SEP}${o.person_id}${SEP}${o.relation}`));
    const nameInUnit = new Map(oc.rows.map((o) => [`${o.unit_id}${SEP}${o.name}`, o.person_id]));

    const unitPlans = new Map<string, UnitPlan>();
    const personPlans = new Map<string, PersonPlan>();

    const plans = rows.map((row): RowPlan => {
      const plan: RowPlan = { row, structureKeys: [], unit: null, person: null, occupancy: 'none' };
      if (!row.unit.code) return plan;

      // Estrutura: cada prefixo do caminho existe ou será criado.
      let parentId: string | null = null;
      let allExist = true;
      const lower = row.structurePath.map((s) => s.toLowerCase());
      for (let i = 0; i < lower.length; i++) {
        const key = lower.slice(0, i + 1).join(SEP);
        let s = structures.get(key);
        if (!s) {
          s = { key, parentKey: i ? lower.slice(0, i).join(SEP) : null, name: row.structurePath[i]!, depth: i + 1, id: null, isNew: true };
          structures.set(key, s);
        }
        plan.structureKeys.push(key);
        if (s.isNew) allExist = false;
        parentId = s.id;
      }

      // Unidade.
      const uk = unitKey(row.structurePath, row.unit.code);
      let unit = unitPlans.get(uk);
      if (!unit) {
        const db = allExist ? unitsDb.get(`${parentId ?? ''}${SEP}${row.unit.code.toLowerCase()}`) : undefined;
        unit = { key: uk, structureKey: plan.structureKeys.at(-1) ?? null, row, id: db?.id ?? null, isNew: !db, payerPersonId: db?.payer ?? null };
        unitPlans.set(uk, unit);
      } else if (unit.isNew && unit.row.errors.length && !row.errors.length) {
        // A unidade nova usa os dados da primeira linha válida que a cita.
        unit.row = row;
      }
      plan.unit = unit;
      if (!row.person) return plan;

      // Pessoa: CPF > e-mail > nome dentro da unidade existente.
      const p = row.person;
      let existingId: string | null = null;
      if (p.cpf) {
        const h = cpfHash(p.cpf);
        existingId = byCpf.get(h)?.id ?? null;
        const e = !existingId && p.email ? byEmail.get(p.email) : undefined;
        if (e?.cpf_hash && e.cpf_hash !== h) row.errors.push({ field: 'email', message: 'Este e-mail já pertence a outra pessoa do condomínio' });
        else if (e) existingId = e.id;
      } else if (p.email) {
        existingId = byEmail.get(p.email)?.id ?? null;
      } else if (unit.id) {
        existingId = nameInUnit.get(`${unit.id}${SEP}${p.fullName.toLowerCase()}`) ?? null;
      }
      const pk = existingId ? `id:${existingId}` : (personKey(p) ?? `nome:${uk}${SEP}${p.fullName.toLowerCase()}`);
      let person = personPlans.get(pk);
      if (!person) {
        person = { key: pk, input: p, id: existingId, isNew: !existingId };
        personPlans.set(pk, person);
      }
      plan.person = person;

      // Vínculo e responsável financeiro.
      const linked = Boolean(unit.id && person.id && activeLinks.has(`${unit.id}${SEP}${person.id}${SEP}${row.relation}`));
      plan.occupancy = linked ? 'existing' : 'create';
      if (row.isFinancialResponsible && !linked && unit.payerPersonId) {
        row.errors.push({ field: 'responsavel_financeiro', message: 'A unidade já tem responsável financeiro. Troque pela ficha da unidade.' });
      }
      return plan;
    });
    return { plans, structureByKey: structures };
  }

  private async write(
    tx: pg.PoolClient,
    ctx: RequestContext,
    w: { structureByKey: Map<string, StructurePlan>; newStructures: StructurePlan[]; newUnits: UnitPlan[]; newPeople: PersonPlan[]; rows: RowPlan[] },
  ): Promise<void> {
    const log = (action: string, type: string, id: string, after: Record<string, unknown>) =>
      this.audit.record(tx, ctx, { action, resource: { type, id }, outcome: 'success', diff: { after: { ...after, source: 'import' } } });

    for (const s of [...w.newStructures].sort((a, b) => a.depth - b.depth)) {
      const parentId = s.parentKey ? w.structureByKey.get(s.parentKey)!.id : null;
      const kind = inferStructureKind(s.name);
      const { rows } = await tx.query<{ id: string }>(
        'INSERT INTO app.structures (tenant_id, parent_id, kind, name, depth) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [ctx.tenantId, parentId, kind, s.name, s.depth],
      );
      s.id = rows[0]!.id;
      await log('structure.create', 'structure', s.id, { parentId, kind, name: s.name });
    }

    for (const u of w.newUnits) {
      const structureId = u.structureKey ? w.structureByKey.get(u.structureKey)!.id : null;
      const d = u.row.unit;
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.units (tenant_id, structure_id, code, kind, floor, area_m2, ideal_fraction) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [ctx.tenantId, structureId, d.code, d.kind, d.floor, d.areaM2, d.idealFraction],
      );
      u.id = rows[0]!.id;
      await log('unit.create', 'unit', u.id, { structureId, ...d });
    }

    for (const p of w.newPeople) {
      const b = p.input;
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.people (tenant_id, user_id, full_name, cpf_enc, cpf_hash, cpf_masked, email, phone, birth_date)
         VALUES ($1, (SELECT u.id FROM app.users u WHERE u.email = $6), $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [ctx.tenantId, b.fullName, b.cpf ? encryptPII(b.cpf) : null, b.cpf ? cpfHash(b.cpf) : null, b.cpf ? maskCPF(b.cpf) : null, b.email ?? null, b.phone ?? null, b.birthDate ?? null],
      );
      p.id = rows[0]!.id;
      // Sem CPF na auditoria (invariante 6).
      await log('person.create', 'person', p.id, { fullName: b.fullName, email: b.email ?? null, phone: b.phone ?? null, birthDate: b.birthDate ?? null, hasCpf: Boolean(b.cpf) });
    }

    for (const r of w.rows) {
      if (r.occupancy !== 'create' || !r.unit || !r.person) continue;
      const startsOn = r.row.startsOn ?? today();
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.occupancies (tenant_id, unit_id, person_id, relation, is_financial_responsible, starts_on)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [ctx.tenantId, r.unit.id, r.person.id, r.row.relation, r.row.isFinancialResponsible, startsOn],
      );
      await log('occupancy.create', 'occupancy', rows[0]!.id, {
        unitId: r.unit.id,
        personId: r.person.id,
        relation: r.row.relation,
        isFinancialResponsible: r.row.isFinancialResponsible,
        startsOn,
      });
    }
  }
}

function rowResult(p: RowPlan, structures: Map<string, StructurePlan>): ImportRowResult {
  return {
    line: p.row.line,
    unitLabel: [...p.row.structurePath, p.row.unit.code].filter(Boolean).join(' › '),
    personName: p.row.person?.fullName ?? null,
    relation: p.row.relation,
    isFinancialResponsible: p.row.isFinancialResponsible,
    structure: p.structureKeys.length === 0 ? 'none' : p.structureKeys.some((k) => structures.get(k)!.isNew) ? 'create' : 'existing',
    unit: !p.unit ? 'none' : p.unit.isNew ? 'create' : 'existing',
    person: !p.person ? 'none' : p.person.isNew ? 'create' : 'existing',
    occupancy: p.occupancy,
    errors: p.row.errors,
  };
}
