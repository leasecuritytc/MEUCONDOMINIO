import {
  CHARGE_KIND_LABELS,
  CHARGE_STATUS_LABELS,
  INCIDENT_STATUS_LABELS,
  LGPD_KIND_LABELS,
  LGPD_STATUS_LABELS,
  NOTICE_CATEGORY_LABELS,
  OCCUPANCY_STATUS_LABELS,
  REPORT_SECTION_TITLES,
  TICKET_STATUS_LABELS,
  TICKET_TYPE_LABELS,
  WO_ORIGIN_LABELS,
  WO_STATUS_LABELS,
  ratioBp,
  type ReportMetric,
  type ReportSection,
  type ReportSectionKey,
} from '@s3c/contracts';
import type pg from 'pg';

/**
 * Coletores do relatório. Rodam numa transação do PRÓPRIO condomínio (withTenant, RLS ligada):
 * mesmo que uma consulta esqueça o filtro, o banco não devolve linha de outro condomínio.
 * Só agregados: nenhuma coluna pessoal (nome, CPF, e-mail, telefone, placa) é lida.
 */

export interface Period {
  from: string;
  to: string;
}

const TZ = `'America/Sao_Paulo'`;
/** Data local (fuso do Brasil) de uma coluna timestamptz dentro do período [$1, $2]. */
const inPeriod = (col: string) => `(${col} AT TIME ZONE ${TZ})::date BETWEEN $1::date AND $2::date`;

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);
const metric = (key: string, label: string, value: number | null, unit: ReportMetric['unit'] = 'count'): ReportMetric => ({ key, label, value, unit });
const label = (map: Record<string, string>, k: string) => map[k] ?? k;

/** Só envia o período quando a consulta usa $1/$2 (o PostgreSQL recusa parâmetro sobrando). */
const params = (sql: string, p: Period) => (/\$[12]\b/.test(sql) ? [p.from, p.to] : []);
async function one<R extends pg.QueryResultRow>(tx: pg.PoolClient, sql: string, p: Period): Promise<R> {
  return (await tx.query<R>(sql, params(sql, p))).rows[0]!;
}
async function many<R extends pg.QueryResultRow>(tx: pg.PoolClient, sql: string, p: Period): Promise<R[]> {
  return (await tx.query<R>(sql, params(sql, p))).rows;
}

async function cadastro(tx: pg.PoolClient, p: Period): Promise<ReportSection> {
  const r = await one(
    tx,
    `SELECT
       (SELECT count(*) FROM app.structures) AS structures,
       (SELECT count(*) FROM app.units WHERE ended_at IS NULL) AS units,
       (SELECT count(*) FROM app.people WHERE ended_at IS NULL AND anonymized_at IS NULL) AS people,
       (SELECT count(*) FROM app.people WHERE ${inPeriod('created_at')}) AS people_new,
       (SELECT count(*) FROM app.occupancies WHERE is_resident AND (ends_on IS NULL OR ends_on > current_date)) AS residents,
       (SELECT count(*) FROM app.vehicles WHERE ended_at IS NULL) AS vehicles,
       (SELECT count(*) FROM app.pets WHERE ended_at IS NULL) AS pets`,
    p,
  );
  const occ = await many<{ s: string | null; c: string }>(tx, `SELECT occupancy_status AS s, count(*) AS c FROM app.units WHERE ended_at IS NULL GROUP BY 1 ORDER BY 2 DESC`, p);
  return {
    key: 'cadastro',
    title: REPORT_SECTION_TITLES.cadastro,
    metrics: [
      metric('structures', 'Blocos/estruturas', n(r.structures)),
      metric('units', 'Unidades ativas', n(r.units)),
      metric('people', 'Pessoas cadastradas', n(r.people)),
      metric('people_new', 'Pessoas cadastradas no período', n(r.people_new)),
      metric('residents', 'Moradores com vínculo ativo', n(r.residents)),
      metric('vehicles', 'Veículos', n(r.vehicles)),
      metric('pets', 'Pets', n(r.pets)),
    ],
    tables: [
      {
        caption: 'Unidades por situação de ocupação',
        columns: ['Situação', 'Unidades'],
        units: ['text', 'count'],
        rows: occ.map((o) => [o.s ? label(OCCUPANCY_STATUS_LABELS, o.s) : 'Não informada', n(o.c)]),
      },
    ],
  };
}

async function financeiro(tx: pg.PoolClient, p: Period): Promise<ReportSection> {
  // Cobranças com vencimento no período. Canceladas e renegociadas (substituídas) não contam como emitidas.
  const base = `FROM app.charges WHERE due_date BETWEEN $1::date AND $2::date`;
  const r = await one(
    tx,
    `SELECT
       count(*) FILTER (WHERE status NOT IN ('cancelled', 'renegotiated')) AS issued,
       coalesce(sum(amount_cents) FILTER (WHERE status NOT IN ('cancelled', 'renegotiated')), 0) AS issued_cents,
       count(*) FILTER (WHERE status IN ('received', 'received_late', 'confirmed')) AS received,
       coalesce(sum(paid_cents) FILTER (WHERE status IN ('received', 'received_late', 'confirmed')), 0) AS received_cents,
       count(*) FILTER (WHERE status = 'received_late') AS received_late,
       count(*) FILTER (WHERE status = 'pending') AS pending,
       coalesce(sum(amount_cents) FILTER (WHERE status = 'pending'), 0) AS pending_cents,
       count(*) FILTER (WHERE status = 'overdue') AS overdue,
       coalesce(sum(amount_cents) FILTER (WHERE status = 'overdue'), 0) AS overdue_cents,
       count(DISTINCT unit_id) FILTER (WHERE status = 'overdue') AS overdue_units
     ${base}`,
    p,
  );
  const byStatus = await many<{ s: string; c: string; v: string }>(tx, `SELECT status AS s, count(*) AS c, sum(amount_cents) AS v ${base} GROUP BY 1 ORDER BY 2 DESC`, p);
  const byKind = await many<{ k: string; c: string; v: string }>(
    tx,
    `SELECT kind AS k, count(*) AS c, sum(amount_cents) AS v ${base} AND status NOT IN ('cancelled', 'renegotiated') GROUP BY 1 ORDER BY 3 DESC`,
    p,
  );
  const issuedCents = n(r.issued_cents);
  return {
    key: 'financeiro',
    title: REPORT_SECTION_TITLES.financeiro,
    metrics: [
      metric('issued', 'Cobranças emitidas', n(r.issued)),
      metric('issued_cents', 'Valor emitido', issuedCents, 'cents'),
      metric('received_cents', 'Valor recebido', n(r.received_cents), 'cents'),
      metric('received_late', 'Pagas com atraso', n(r.received_late)),
      metric('pending_cents', 'A vencer / em aberto', n(r.pending_cents), 'cents'),
      metric('overdue_cents', 'Vencido e não pago', n(r.overdue_cents), 'cents'),
      metric('overdue_units', 'Unidades com atraso', n(r.overdue_units)),
      metric('delinquency_bp', 'Inadimplência (valor vencido ÷ emitido)', ratioBp(n(r.overdue_cents), issuedCents), 'bp'),
    ],
    tables: [
      { caption: 'Cobranças por situação', columns: ['Situação', 'Quantidade', 'Valor'], units: ['text', 'count', 'cents'], rows: byStatus.map((x) => [label(CHARGE_STATUS_LABELS, x.s), n(x.c), n(x.v)]) },
      { caption: 'Emitido por tipo de cobrança', columns: ['Tipo', 'Quantidade', 'Valor'], units: ['text', 'count', 'cents'], rows: byKind.map((x) => [label(CHARGE_KIND_LABELS, x.k), n(x.c), n(x.v)]) },
    ],
  };
}

async function chamados(tx: pg.PoolClient, p: Period): Promise<ReportSection> {
  const w = `WHERE ${inPeriod('created_at')}`;
  const r = await one(
    tx,
    `SELECT count(*) AS total,
       count(*) FILTER (WHERE resolved_at IS NOT NULL) AS resolved,
       count(*) FILTER (WHERE status NOT IN ('resolved', 'closed', 'dismissed')) AS open,
       count(*) FILTER (WHERE sla_due_at IS NOT NULL AND coalesce(resolved_at, now()) > sla_due_at) AS sla_breached,
       avg(extract(epoch FROM (first_response_at - created_at)) / 3600) FILTER (WHERE first_response_at IS NOT NULL) AS first_response_h,
       avg(extract(epoch FROM (resolved_at - created_at)) / 3600) FILTER (WHERE resolved_at IS NOT NULL) AS resolution_h,
       avg(rating) AS rating
     FROM app.tickets ${w}`,
    p,
  );
  const byType = await many<{ k: string; c: string }>(tx, `SELECT type AS k, count(*) AS c FROM app.tickets ${w} GROUP BY 1 ORDER BY 2 DESC`, p);
  const byStatus = await many<{ k: string; c: string }>(tx, `SELECT status AS k, count(*) AS c FROM app.tickets ${w} GROUP BY 1 ORDER BY 2 DESC`, p);
  const total = n(r.total);
  return {
    key: 'chamados',
    title: REPORT_SECTION_TITLES.chamados,
    metrics: [
      metric('total', 'Chamados abertos no período', total),
      metric('resolved', 'Resolvidos', n(r.resolved)),
      metric('open', 'Ainda em andamento', n(r.open)),
      metric('resolved_bp', 'Taxa de resolução', ratioBp(n(r.resolved), total), 'bp'),
      metric('sla_breached', 'Fora do prazo (SLA)', n(r.sla_breached)),
      metric('first_response_h', 'Tempo médio até a 1ª resposta', nOrNull(r.first_response_h), 'hours'),
      metric('resolution_h', 'Tempo médio de resolução', nOrNull(r.resolution_h), 'hours'),
      metric('rating', 'Avaliação média (1 a 5)', nOrNull(r.rating)),
    ],
    tables: [
      { caption: 'Chamados por tipo', columns: ['Tipo', 'Quantidade'], units: ['text', 'count'], rows: byType.map((x) => [label(TICKET_TYPE_LABELS, x.k), n(x.c)]) },
      { caption: 'Chamados por situação atual', columns: ['Situação', 'Quantidade'], units: ['text', 'count'], rows: byStatus.map((x) => [label(TICKET_STATUS_LABELS, x.k), n(x.c)]) },
    ],
  };
}

async function manutencao(tx: pg.PoolClient, p: Period): Promise<ReportSection> {
  const w = `WHERE ${inPeriod('created_at')}`;
  const r = await one(
    tx,
    `SELECT count(*) AS total,
       count(*) FILTER (WHERE status IN ('completed', 'accepted')) AS done,
       count(*) FILTER (WHERE status NOT IN ('completed', 'accepted', 'rejected', 'cancelled')) AS open,
       coalesce(sum(approved_cents) FILTER (WHERE approved_at IS NOT NULL AND status <> 'cancelled'), 0) AS approved_cents,
       count(*) FILTER (WHERE in_warranty) AS warranty,
       avg(extract(epoch FROM (completed_at - created_at)) / 86400) FILTER (WHERE completed_at IS NOT NULL) AS days_to_complete,
       avg(rating) AS rating
     FROM app.work_orders ${w}`,
    p,
  );
  const byOrigin = await many<{ k: string; c: string; v: string }>(
    tx,
    `SELECT origin AS k, count(*) AS c, coalesce(sum(approved_cents) FILTER (WHERE approved_at IS NOT NULL AND status <> 'cancelled'), 0) AS v FROM app.work_orders ${w} GROUP BY 1 ORDER BY 2 DESC`,
    p,
  );
  const byStatus = await many<{ k: string; c: string }>(tx, `SELECT status AS k, count(*) AS c FROM app.work_orders ${w} GROUP BY 1 ORDER BY 2 DESC`, p);
  return {
    key: 'manutencao',
    title: REPORT_SECTION_TITLES.manutencao,
    metrics: [
      metric('total', 'Ordens de serviço abertas no período', n(r.total)),
      metric('done', 'Concluídas', n(r.done)),
      metric('open', 'Em andamento', n(r.open)),
      metric('approved_cents', 'Valor aprovado', n(r.approved_cents), 'cents'),
      metric('warranty', 'Atendidas na garantia', n(r.warranty)),
      metric('days_to_complete', 'Prazo médio até a conclusão', nOrNull(r.days_to_complete), 'days'),
      metric('rating', 'Avaliação média (1 a 5)', nOrNull(r.rating)),
    ],
    tables: [
      { caption: 'Ordens por origem', columns: ['Origem', 'Quantidade', 'Valor aprovado'], units: ['text', 'count', 'cents'], rows: byOrigin.map((x) => [label(WO_ORIGIN_LABELS, x.k), n(x.c), n(x.v)]) },
      { caption: 'Ordens por situação atual', columns: ['Situação', 'Quantidade'], units: ['text', 'count'], rows: byStatus.map((x) => [label(WO_STATUS_LABELS, x.k), n(x.c)]) },
    ],
  };
}

async function avisos(tx: pg.PoolClient, p: Period): Promise<ReportSection> {
  const w = `WHERE published_at IS NOT NULL AND ${inPeriod('published_at')}`;
  const r = await one(
    tx,
    `SELECT count(*) AS total,
       count(*) FILTER (WHERE priority = 'urgent') AS urgent,
       count(*) FILTER (WHERE requires_ack) AS with_ack,
       coalesce(sum(recipients_count), 0) AS recipients,
       (SELECT count(*) FROM app.notice_recipients nr JOIN app.notices n2 ON n2.tenant_id = nr.tenant_id AND n2.id = nr.notice_id
          WHERE n2.published_at IS NOT NULL AND (n2.published_at AT TIME ZONE ${TZ})::date BETWEEN $1::date AND $2::date AND nr.opened_at IS NOT NULL) AS opened
     FROM app.notices ${w}`,
    p,
  );
  const byCat = await many<{ k: string; c: string }>(tx, `SELECT category AS k, count(*) AS c FROM app.notices ${w} GROUP BY 1 ORDER BY 2 DESC`, p);
  return {
    key: 'avisos',
    title: REPORT_SECTION_TITLES.avisos,
    metrics: [
      metric('total', 'Avisos publicados', n(r.total)),
      metric('urgent', 'Urgentes', n(r.urgent)),
      metric('with_ack', 'Com confirmação de leitura', n(r.with_ack)),
      metric('recipients', 'Destinatários alcançados', n(r.recipients)),
      metric('open_bp', 'Taxa de abertura', ratioBp(n(r.opened), n(r.recipients)), 'bp'),
    ],
    tables: [{ caption: 'Avisos por categoria', columns: ['Categoria', 'Quantidade'], units: ['text', 'count'], rows: byCat.map((x) => [label(NOTICE_CATEGORY_LABELS, x.k), n(x.c)]) }],
  };
}

async function privacidade(tx: pg.PoolClient, p: Period): Promise<ReportSection> {
  const w = `WHERE ${inPeriod('opened_at')}`;
  const r = await one(
    tx,
    `SELECT count(*) AS total,
       count(*) FILTER (WHERE status IN ('fulfilled', 'rejected')) AS answered,
       count(*) FILTER (WHERE coalesce((resolved_at AT TIME ZONE ${TZ})::date, current_date) > due_on) AS late,
       avg(extract(epoch FROM (resolved_at - opened_at)) / 86400) FILTER (WHERE resolved_at IS NOT NULL) AS days,
       (SELECT count(*) FROM app.security_incidents WHERE ${inPeriod('aware_at')}) AS incidents,
       (SELECT count(*) FROM app.security_incidents WHERE ${inPeriod('aware_at')} AND anpd_reported_at IS NOT NULL) AS anpd
     FROM app.data_subject_requests ${w}`,
    p,
  );
  const byKind = await many<{ k: string; s: string; c: string }>(tx, `SELECT kind AS k, status AS s, count(*) AS c FROM app.data_subject_requests ${w} GROUP BY 1, 2 ORDER BY 1, 2`, p);
  const inc = await many<{ s: string; c: string }>(tx, `SELECT status AS s, count(*) AS c FROM app.security_incidents WHERE ${inPeriod('aware_at')} GROUP BY 1 ORDER BY 2 DESC`, p);
  return {
    key: 'privacidade',
    title: REPORT_SECTION_TITLES.privacidade,
    metrics: [
      metric('requests', 'Pedidos de titulares', n(r.total)),
      metric('answered', 'Respondidos', n(r.answered)),
      metric('late', 'Respondidos ou pendentes fora do prazo de 15 dias', n(r.late)),
      metric('days', 'Tempo médio de resposta', nOrNull(r.days), 'days'),
      metric('incidents', 'Incidentes de segurança', n(r.incidents)),
      metric('anpd', 'Incidentes comunicados à ANPD', n(r.anpd)),
    ],
    tables: [
      { caption: 'Pedidos de titulares por tipo e situação', columns: ['Tipo', 'Situação', 'Quantidade'], units: ['text', 'text', 'count'], rows: byKind.map((x) => [label(LGPD_KIND_LABELS, x.k), label(LGPD_STATUS_LABELS, x.s), n(x.c)]) },
      { caption: 'Incidentes por situação', columns: ['Situação', 'Quantidade'], units: ['text', 'count'], rows: inc.map((x) => [label(INCIDENT_STATUS_LABELS, x.s), n(x.c)]) },
    ],
  };
}

const COLLECTORS: Record<ReportSectionKey, (tx: pg.PoolClient, p: Period) => Promise<ReportSection>> = { cadastro, financeiro, chamados, manutencao, avisos, privacidade };

export async function collectSections(tx: pg.PoolClient, keys: readonly ReportSectionKey[], p: Period): Promise<ReportSection[]> {
  const out: ReportSection[] = [];
  for (const k of keys) out.push(await COLLECTORS[k](tx, p)); // sequencial: uma transação, um cliente
  return out;
}

