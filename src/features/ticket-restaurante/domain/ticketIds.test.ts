import { describe, expect, it } from 'vitest';
import { createTicketId } from './ticketIds';
import { saveTicketRestaurantAbsencePreviewRows } from './importAbsences';
import { sameTicketEmployee } from './ticketPeople';

describe('Ticket Restaurante identities', () => {
  it('generates unique identifiers even in a single batch', () => {
    const ids = Array.from({ length: 100 }, createTicketId);
    expect(new Set(ids).size).toBe(100);
  });
  it('does not reuse a removed absence identity', () => {
    const rows = [{ id: 'preview', empleado: '1', nombreApellidos: 'Ana García', desde: '2026-06-01', hasta: '2026-06-02', motivo: 'ENF', totalDias: '2', afectaTicket: true, errors: [] }];
    const first = saveTicketRestaurantAbsencePreviewRows([], rows);
    const second = saveTicketRestaurantAbsencePreviewRows([], rows);
    expect(first.errors).toEqual([]);
    expect(second.errors).toEqual([]);
    expect(first.absences[0].id).not.toBe(second.absences[0].id);
  });
  it('normalizes employee numbers for order exclusions and adjustments', () => {
    expect(sameTicketEmployee('00012', '12')).toBe(true);
    expect(sameTicketEmployee('12', '13')).toBe(false);
  });
});
