import { describe, expect, it } from 'vitest';
import { formatDateBR, formatDateTimeBR, formatDayBR } from './datetime.js';

describe('datas no fuso de Brasília', () => {
  it('converte o instante UTC para o horário de Brasília', () => {
    expect(formatDateTimeBR('2026-12-03T12:11:57Z')).toBe('03/12/2026, 09:11');
  });
  it('o dia segue Brasília perto da meia-noite UTC', () => {
    expect(formatDateBR('2026-12-03T01:30:00Z')).toBe('02/12/2026');
    expect(formatDateBR(new Date('2026-12-03T12:00:00Z'))).toBe('03/12/2026');
  });
  it('data de calendário não sofre conversão', () => {
    expect(formatDayBR('2026-01-01')).toBe('01/01/2026');
  });
});
