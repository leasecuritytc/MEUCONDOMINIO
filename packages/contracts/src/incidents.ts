import { z } from 'zod';

/**
 * Incidente de segurança com dados pessoais (LGPD art. 48; Resolução CD/ANPD nº 15/2024).
 * O condomínio é o controlador. Havendo risco ou dano relevante aos titulares, a comunicação à ANPD
 * e aos titulares sai em até 3 dias úteis do conhecimento do incidente.
 * A plataforma prepara o relatório e registra o protocolo; o envio à ANPD é feito pelo encarregado no
 * formulário oficial (não há integração automática).
 */

export const INCIDENT_NATURES = ['confidentiality', 'integrity', 'availability'] as const;
export type IncidentNature = (typeof INCIDENT_NATURES)[number];
export const INCIDENT_NATURE_LABELS: Record<IncidentNature, string> = {
  confidentiality: 'Confidencialidade (acesso ou divulgação indevidos)',
  integrity: 'Integridade (alteração indevida)',
  availability: 'Disponibilidade (perda ou indisponibilidade)',
};

export const INCIDENT_DATA_CATEGORIES = ['identification', 'contact', 'financial', 'credentials', 'health', 'biometric', 'children', 'location', 'documents'] as const;
export type IncidentDataCategory = (typeof INCIDENT_DATA_CATEGORIES)[number];
export const INCIDENT_DATA_LABELS: Record<IncidentDataCategory, string> = {
  identification: 'Identificação (nome, CPF)',
  contact: 'Contato (e-mail, telefone)',
  financial: 'Financeiros (cobranças, pagamentos)',
  credentials: 'Credenciais e autenticação',
  health: 'Saúde',
  biometric: 'Biometria',
  children: 'Crianças e adolescentes',
  location: 'Localização e acessos',
  documents: 'Documentos e anexos',
};
/** Categorias que, por si, indicam potencial de dano relevante. */
export const SENSITIVE_INCIDENT_DATA: readonly IncidentDataCategory[] = ['financial', 'credentials', 'health', 'biometric', 'children'];

export const INCIDENT_SUBJECTS = ['residents', 'employees', 'providers', 'visitors', 'minors'] as const;
export type IncidentSubject = (typeof INCIDENT_SUBJECTS)[number];
export const INCIDENT_SUBJECT_LABELS: Record<IncidentSubject, string> = { residents: 'Moradores', employees: 'Colaboradores', providers: 'Prestadores', visitors: 'Visitantes', minors: 'Menores de idade' };

export const INCIDENT_STATUSES = ['open', 'assessed', 'reported', 'closed'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = { open: 'Aberto', assessed: 'Avaliado', reported: 'Comunicado', closed: 'Encerrado' };

export const RISK_LEVELS = ['low', 'medium', 'high'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export const RISK_LABELS: Record<RiskLevel, string> = { low: 'Baixo', medium: 'Médio', high: 'Alto' };

/** Prazo de comunicação à ANPD e aos titulares: 3 dias úteis (Res. CD/ANPD 15/2024, art. 6º). */
export const ANPD_DEADLINE_BUSINESS_DAYS = 3;

const BR_OFFSET_MS = -3 * 3_600_000;
/** Fim do n-ésimo dia útil (sáb. e dom. não contam; feriados não são considerados) após a ciência, às 23:59:59 de Brasília. */
export function endOfBusinessDay(fromIso: string, n: number): string {
  const local = new Date(Date.parse(fromIso) + BR_OFFSET_MS);
  const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return new Date(d.getTime() + 86_399_000 - BR_OFFSET_MS).toISOString();
}
export const incidentDeadline = (awareAtIso: string): string => endOfBusinessDay(awareAtIso, ANPD_DEADLINE_BUSINESS_DAYS);

export interface RiskSuggestion { level: RiskLevel; relevant: boolean; reasons: string[] }
/** Sugestão (não decisão): quem decide é o controlador, com o encarregado. */
export function suggestRisk(i: { nature: readonly IncidentNature[]; dataCategories: readonly IncidentDataCategory[]; affectedCount: number | null; subjects: readonly IncidentSubject[] }): RiskSuggestion {
  const reasons: string[] = [];
  const sensitive = i.dataCategories.filter((c) => SENSITIVE_INCIDENT_DATA.includes(c));
  const harmful = i.nature.includes('confidentiality') || i.nature.includes('integrity');
  const large = (i.affectedCount ?? 0) >= 100;
  if (sensitive.length && harmful) reasons.push(`Dados de maior risco envolvidos: ${sensitive.map((c) => INCIDENT_DATA_LABELS[c]).join(', ')}`);
  if (i.subjects.includes('minors') || i.dataCategories.includes('children')) reasons.push('Há dados de crianças ou adolescentes');
  if (large) reasons.push('Grande número de titulares (100 ou mais)');
  if (i.nature.includes('availability') && !harmful) reasons.push('Só indisponibilidade: avalie se há impacto aos direitos dos titulares');
  const relevant = (sensitive.length > 0 && harmful) || large || i.subjects.includes('minors');
  const level: RiskLevel = relevant && sensitive.length > 0 && (large || sensitive.some((c) => c === 'health' || c === 'biometric' || c === 'credentials' || c === 'children')) ? 'high' : relevant ? 'medium' : harmful ? 'medium' : 'low';
  if (!reasons.length) reasons.push('Sem indício automático de risco relevante: documente o raciocínio');
  return { level, relevant, reasons };
}

const text = (min: number, max: number, msg?: string) => z.string().trim().min(min, msg ?? `Mínimo de ${min} caracteres`).max(max);
const set = <T extends readonly [string, ...string[]]>(v: T, msg: string) => z.array(z.enum(v)).min(1, msg).max(v.length).refine((a) => new Set(a).size === a.length, 'Itens repetidos');

export const incidentInputSchema = z.object({
  title: text(5, 120),
  description: text(20, 4000, 'Descreva o que aconteceu (mín. 20 caracteres)'),
  occurredAt: z.string().datetime({ offset: true }).nullish(),
  awareAt: z.string().datetime({ offset: true }),
  nature: set(INCIDENT_NATURES, 'Escolha ao menos uma natureza'),
  dataCategories: set(INCIDENT_DATA_CATEGORIES, 'Escolha ao menos uma categoria de dados'),
  subjects: set(INCIDENT_SUBJECTS, 'Escolha quem foi afetado'),
  affectedCount: z.number().int().min(0).max(1_000_000).nullish(),
  cause: text(0, 2000).nullish(),
  consequences: text(0, 2000).nullish(),
  containment: text(10, 2000, 'Descreva as medidas já adotadas (mín. 10 caracteres)'),
}).refine((v) => !v.occurredAt || Date.parse(v.occurredAt) <= Date.parse(v.awareAt), { path: ['occurredAt'], message: 'A ocorrência não pode ser depois da ciência' })
  .refine((v) => Date.parse(v.awareAt) <= Date.now() + 5 * 60_000, { path: ['awareAt'], message: 'A ciência não pode estar no futuro' });
export type IncidentInput = z.infer<typeof incidentInputSchema>;

export const incidentAssessSchema = z.object({
  riskLevel: z.enum(RISK_LEVELS),
  relevantRisk: z.boolean(),
  justification: text(20, 2000, 'Justifique a avaliação (mín. 20 caracteres)'),
  dpoName: text(3, 120).nullish(),
  dpoContact: text(5, 200).nullish(),
}).superRefine((v, ctx) => {
  if (v.relevantRisk && !v.dpoName) ctx.addIssue({ code: 'custom', path: ['dpoName'], message: 'Informe o encarregado para a comunicação à ANPD' });
  if (v.relevantRisk && !v.dpoContact) ctx.addIssue({ code: 'custom', path: ['dpoContact'], message: 'Informe o contato do encarregado' });
});
export const incidentNoteSchema = z.object({ text: text(5, 2000) });
export const incidentAnpdSchema = z.object({
  protocol: text(3, 80, 'Informe o protocolo da ANPD'),
  reportedAt: z.string().datetime({ offset: true }),
  /** Obrigatório quando passou do prazo. */
  delayReason: text(10, 1000).nullish(),
});
export const incidentSubjectsSchema = z.object({
  notifiedAt: z.string().datetime({ offset: true }),
  via: text(5, 300, 'Diga como os titulares foram avisados'),
});
export const incidentCloseSchema = z.object({ reason: text(10, 1000, 'Explique o encerramento (mín. 10 caracteres)') });

export interface IncidentEvent { id: string; kind: string; text: string; createdAt: string; actorName: string | null }
export interface IncidentView {
  id: string;
  number: number;
  title: string;
  description: string;
  occurredAt: string | null;
  awareAt: string;
  nature: IncidentNature[];
  dataCategories: IncidentDataCategory[];
  subjects: IncidentSubject[];
  affectedCount: number | null;
  cause: string | null;
  consequences: string | null;
  containment: string;
  status: IncidentStatus;
  riskLevel: RiskLevel | null;
  relevantRisk: boolean | null;
  justification: string | null;
  dpoName: string | null;
  dpoContact: string | null;
  deadlineAt: string | null;
  deadlineOverdue: boolean;
  anpdProtocol: string | null;
  anpdReportedAt: string | null;
  anpdDelayReason: string | null;
  subjectsNotifiedAt: string | null;
  subjectsNotifiedVia: string | null;
  closedAt: string | null;
  closureReason: string | null;
  createdAt: string;
  suggestion: RiskSuggestion;
}

/** Impedimentos para encerrar. Lista vazia = pode. */
export function incidentCloseBlockers(i: { status: IncidentStatus; relevantRisk: boolean | null; anpdReportedAt: string | null; subjectsNotifiedAt: string | null }): string[] {
  const out: string[] = [];
  if (i.status === 'closed') out.push('O incidente já está encerrado');
  if (i.status === 'open') out.push('Avalie o risco antes de encerrar');
  if (i.relevantRisk) {
    if (!i.anpdReportedAt) out.push('Registre a comunicação à ANPD antes de encerrar');
    if (!i.subjectsNotifiedAt) out.push('Registre o aviso aos titulares antes de encerrar');
  }
  return out;
}

const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)) : 'não informado');
const list = <T extends string>(a: readonly T[], labels: Record<T, string>) => a.map((x) => `- ${labels[x]}`).join('\n');

/** Relatório no roteiro do formulário de comunicação de incidente da ANPD, para o encarregado conferir e enviar. */
export function renderAnpdReport(i: IncidentView, c: { legalName: string; cnpj: string }): string {
  const cnpj = c.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  return [
    `# Comunicação de incidente de segurança — nº ${i.number}`,
    `Rascunho para o encarregado. Envie pelo formulário oficial da ANPD e registre o protocolo na plataforma.`,
    `\n## 1. Controlador`,
    `${c.legalName} — CNPJ ${cnpj}`,
    `Operador: SECURITY3C (plataforma MEUCONDOMINIO)`,
    `\n## 2. Encarregado pelo tratamento`,
    `${i.dpoName ?? 'não informado'} — ${i.dpoContact ?? 'não informado'}`,
    `\n## 3. O incidente`,
    `**${i.title}**`,
    i.description,
    `Ocorrência: ${fmt(i.occurredAt)} · Ciência do controlador: ${fmt(i.awareAt)}`,
    `Prazo de comunicação (3 dias úteis): ${fmt(i.deadlineAt)}`,
    `\n## 4. Natureza`,
    list(i.nature, INCIDENT_NATURE_LABELS),
    `\n## 5. Dados pessoais afetados`,
    list(i.dataCategories, INCIDENT_DATA_LABELS),
    `Dados sensíveis ou de crianças/adolescentes: ${i.dataCategories.some((d) => SENSITIVE_INCIDENT_DATA.includes(d)) ? 'sim' : 'não'}`,
    `\n## 6. Titulares afetados`,
    list(i.subjects, INCIDENT_SUBJECT_LABELS),
    `Quantidade: ${i.affectedCount ?? 'ainda não determinada'}`,
    `\n## 7. Causa e consequências`,
    `Causa: ${i.cause ?? 'em apuração'}`,
    `Consequências e riscos aos titulares: ${i.consequences ?? 'em apuração'}`,
    `Risco avaliado: ${i.riskLevel ? RISK_LABELS[i.riskLevel] : 'não avaliado'} — ${i.justification ?? ''}`,
    `\n## 8. Medidas adotadas`,
    i.containment,
    `\n## 9. Comunicação aos titulares`,
    i.subjectsNotifiedAt ? `Feita em ${fmt(i.subjectsNotifiedAt)} — ${i.subjectsNotifiedVia}` : 'Ainda não realizada',
    i.anpdDelayReason ? `\n## 10. Motivo do atraso\n${i.anpdDelayReason}` : '',
    i.anpdProtocol ? `\n## Protocolo ANPD\n${i.anpdProtocol} (${fmt(i.anpdReportedAt)})` : '',
  ].filter((l) => l !== '').join('\n');
}
