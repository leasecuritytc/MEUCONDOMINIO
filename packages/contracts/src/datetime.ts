/**
 * Datas e horas sempre no fuso do condomínio (Brasília), qualquer que seja o relógio do servidor.
 * Servidores na nuvem rodam em UTC: sem o fuso explícito, as telas mostrariam 3 horas a mais.
 */
export const APP_TIME_ZONE = 'America/Sao_Paulo';

const dateTimeFmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: APP_TIME_ZONE });
const dateFmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: APP_TIME_ZONE });

/** Instante (ISO ou Date) → "02/12/2026, 09:11". */
export const formatDateTimeBR = (v: string | Date): string => dateTimeFmt.format(typeof v === 'string' ? new Date(v) : v);

/** Instante (ISO ou Date) → "02/12/2026", no dia de Brasília. */
export const formatDateBR = (v: string | Date): string => dateFmt.format(typeof v === 'string' ? new Date(v) : v);

/** Data de calendário "AAAA-MM-DD" (sem hora) → "02/12/2026", sem conversão de fuso. */
export const formatDayBR = (day: string): string => {
  const [y, m, d] = day.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};
