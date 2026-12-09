import { describe, expect, it } from 'vitest';
import { applyAbsenceTypeRules, getUnconfiguredAbsenceMotives, preserveExistingAbsenceDecisions } from './absenceTypeRules';

describe('reglas de tipos de ausencia', () => {
  const rules = [{ motivo: 'TEX', descuentaTicket: false }, { motivo: 'ENF', descuentaTicket: true }];

  it('detecta códigos sin regla, normalizados y sin duplicados', () => {
    expect(getUnconfiguredAbsenceMotives([
      { motivo: ' tex ' }, { motivo: 'ENF' }, { motivo: 'abc' },
      { motivo: ' ABC ' }, { motivo: ' XYZ ' }, { motivo: '' },
    ], rules)).toEqual(['ABC', 'XYZ']);
  });

  it('aplica reglas explícitas sin modificar los registros de entrada', () => {
    const rows = [{ motivo: ' tex ', afectaTicket: true }, { motivo: 'enf', afectaTicket: false }];
    expect(applyAbsenceTypeRules(rows, rules).map((row) => row.afectaTicket)).toEqual([false, true]);
    expect(rows.map((row) => row.afectaTicket)).toEqual([true, false]);
  });

  it('no inventa una regla para un código desconocido', () => {
    const rows = [{ motivo: 'OTRO', afectaTicket: false }];
    expect(applyAbsenceTypeRules(rows, rules)).toEqual(rows);
    expect(getUnconfiguredAbsenceMotives(rows, rules)).toEqual(['OTRO']);
  });
  it('conserva decisiones individuales en reimportaciones exactas, pero no en registros nuevos', () => {
    const original = { empleado: '123', motivo: 'ENF', desde: '2026-03-01', hasta: '2026-03-02', afectaTicket: false };
    const exact = { ...original, motivo: ' enf ', afectaTicket: true };
    const newRow = { ...exact, desde: '2026-03-03', hasta: '2026-03-04' };
    expect(preserveExistingAbsenceDecisions([exact, newRow], [original]).map((row) => row.afectaTicket)).toEqual([false, true]);
    expect(preserveExistingAbsenceDecisions([exact], [{ ...original, deletedAt: '2026-03-05' }])[0]?.afectaTicket).toBe(true);
  });
});
