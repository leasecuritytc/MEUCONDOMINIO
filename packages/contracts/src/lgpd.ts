import { z } from 'zod';

/**
 * LGPD (M14, sprint S10). Direitos do titular (art. 18), registro das atividades de tratamento (ROPA, art. 37)
 * e retenção. Anonimizar nunca apaga o histórico financeiro: ele fica por obrigação legal (art. 16, I).
 */

export const LGPD_KINDS = ['access', 'correction', 'anonymization', 'portability', 'objection', 'consent_revocation'] as const;
export type LgpdKind = (typeof LGPD_KINDS)[number];
export const LGPD_KIND_LABELS: Record<LgpdKind, string> = {
  access: 'Acesso aos meus dados',
  correction: 'Correção de dados',
  anonymization: 'Anonimização ou eliminação',
  portability: 'Portabilidade',
  objection: 'Oposição a um tratamento',
  consent_revocation: 'Revogação de consentimento',
};
export const LGPD_STATUSES = ['open', 'in_review', 'fulfilled', 'rejected'] as const;
export type LgpdStatus = (typeof LGPD_STATUSES)[number];
export const LGPD_STATUS_LABELS: Record<LgpdStatus, string> = { open: 'Aberta', in_review: 'Em análise', fulfilled: 'Atendida', rejected: 'Recusada' };
/** Prazo de resposta ao titular (art. 19, II): 15 dias. */
export const LGPD_SLA_DAYS = 15;
/** Guarda dos registros de acesso e da auditoria (diretriz do proprietário): 5 anos. */
export const AUDIT_RETENTION_YEARS = 5;

export const lgpdRequestInputSchema = z.object({
  kind: z.enum(LGPD_KINDS, { error: 'Escolha o tipo de pedido' }),
  description: z.string().trim().min(10, 'Descreva o pedido (mín. 10 caracteres)').max(1000),
});
export const lgpdResolveSchema = z
  .object({
    outcome: z.enum(['fulfilled', 'rejected']),
    resolution: z.string().trim().min(10, 'Explique a resposta ao titular (mín. 10 caracteres)').max(1000),
    /** Só para pedido de anonimização atendido. */
    anonymize: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.anonymize && v.outcome !== 'fulfilled') ctx.addIssue({ code: 'custom', path: ['anonymize'], message: 'Só é possível anonimizar ao atender o pedido' });
  });

export interface LgpdRequestView {
  id: string;
  kind: LgpdKind;
  status: LgpdStatus;
  description: string;
  openedAt: string;
  dueOn: string;
  overdue: boolean;
  requesterName: string;
  resolution: string | null;
  resolvedAt: string | null;
  anonymized: boolean;
}

/** Impedimentos para anonimizar uma pessoa. Lista vazia = pode. */
export function anonymizationBlockers(p: { activeOccupancies: number; openCharges: number; alreadyAnonymized: boolean }): string[] {
  const out: string[] = [];
  if (p.alreadyAnonymized) out.push('Os dados desta pessoa já foram anonimizados');
  if (p.activeOccupancies > 0) out.push('A pessoa ainda tem vínculo ativo com uma unidade: encerre o vínculo antes');
  if (p.openCharges > 0) out.push('A pessoa tem cobranças em aberto: regularize ou cancele antes');
  return out;
}

export interface ProcessingActivity { code: string; name: string; purpose: string; legalBasis: string; data: string[]; retention: string; sensitive: boolean }

/** ROPA do tratamento feito pela plataforma (controlador: o condomínio; operador: SECURITY3C). */
export const ROPA: readonly ProcessingActivity[] = [
  { code: 'registry', name: 'Cadastro de unidades, moradores e dependentes', purpose: 'Administrar o condomínio e identificar quem mora', legalBasis: 'Execução de contrato e legítimo interesse (Lei 4.591/64, Código Civil)', data: ['nome', 'CPF (cifrado)', 'e-mail', 'telefone', 'data de nascimento'], retention: 'Enquanto houver vínculo; depois, anonimização a pedido, preservando o histórico financeiro', sensitive: false },
  { code: 'finance', name: 'Cobrança de taxas condominiais', purpose: 'Emitir boletos e Pix, controlar adimplência', legalBasis: 'Execução de contrato e obrigação legal', data: ['nome', 'CPF/CNPJ', 'unidade', 'valores e datas'], retention: '5 anos após a competência (obrigação legal e prazo prescricional)', sensitive: false },
  { code: 'tickets', name: 'Chamados e reclamações', purpose: 'Registrar e resolver ocorrências; reclamante anônimo para o reclamado', legalBasis: 'Legítimo interesse', data: ['autor', 'texto', 'anexos'], retention: 'Enquanto houver vínculo + 5 anos', sensitive: false },
  { code: 'staff', name: 'Colaboradores e prestadores', purpose: 'Controle de acesso e conformidade trabalhista', legalBasis: 'Execução de contrato e obrigação legal', data: ['nome', 'CPF (cifrado)', 'função', 'documentos'], retention: 'Vigência do vínculo + 5 anos', sensitive: false },
  { code: 'audit', name: 'Auditoria e registros de acesso', purpose: 'Segurança, rastreabilidade e prova', legalBasis: 'Legítimo interesse e obrigação legal (Marco Civil, art. 15)', data: ['usuário', 'ação', 'IP', 'dispositivo', 'data e hora'], retention: '5 anos, imutável, leitura só do superadmin', sensitive: false },
  { code: 'platform_billing', name: 'Cobrança da plataforma', purpose: 'Cobrar o condomínio (CNPJ) pelo uso da plataforma e emitir NFS-e', legalBasis: 'Execução de contrato e obrigação legal', data: ['razão social', 'CNPJ', 'faturas'], retention: '5 anos', sensitive: false },
];
