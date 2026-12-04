import { describe, expect, it } from 'vitest';
import { invalidateChangedTicketAbsenceReviews } from './ticketAbsenceReview';
import { DEFAULT_TICKET_RESTAURANT_CONFIG } from './ticketConfig';
import type { TicketRestaurantAbsence } from './ticketRestauranteTypes';

const reviewed = { absencesReviewed: true, manutencionesReviewed: true, manualDebtsReviewed: true };
const pending = { ...reviewed, absencesReviewed: false };
const config = {
  ...DEFAULT_TICKET_RESTAURANT_CONFIG,
  workflowReviews: { '2026-12': reviewed, '2027-01': reviewed, '2027-02': reviewed, '2027-03': reviewed },
};
const absence: TicketRestaurantAbsence = {
  id: 'ausencia-de-prueba',
  empleado: '1001',
  nombreApellidos: 'Persona ficticia',
  desde: '2026-12-28',
  hasta: '2027-01-03',
  motivo: 'ENF',
  totalDias: 7,
  afectaTicket: true,
  createdAt: '2027-01-04T09:00:00.000Z',
  updatedAt: '2027-01-04T09:00:00.000Z',
  deletedAt: null,
};

describe('revisiones de ausencias por periodo de pedido', () => {
  it('reabre enero y febrero cuando se añade una ausencia que cruza diciembre y enero', () => {
    expect(invalidateChangedTicketAbsenceReviews(config, [], [absence]).workflowReviews).toEqual({
      '2026-12': reviewed,
      '2027-01': pending,
      '2027-02': pending,
      '2027-03': reviewed,
    });
  });

  it('reabre tanto el periodo anterior como el nuevo cuando se corrigen las fechas', () => {
    const original = { ...absence, desde: '2026-12-01', hasta: '2026-12-07' };
    const edited = { ...absence, desde: '2027-01-01', hasta: '2027-01-07' };
    expect(invalidateChangedTicketAbsenceReviews(config, [original], [edited]).workflowReviews).toEqual({
      '2026-12': reviewed,
      '2027-01': pending,
      '2027-02': pending,
      '2027-03': reviewed,
    });
  });

  it('reabre las revisiones en una eliminación y en una corrección del descuento', () => {
    const deletion = { ...absence, deletedAt: '2027-01-05T10:00:00.000Z' };
    for (const updated of [deletion, { ...absence, afectaTicket: false }]) {
      const result = invalidateChangedTicketAbsenceReviews(config, [absence], [updated]);
      expect(result.workflowReviews?.['2027-01']).toEqual(pending);
      expect(result.workflowReviews?.['2027-02']).toEqual(pending);
    }
  });

  it('conserva las marcas al volver a importar los mismos datos', () => {
    const duplicate = { ...absence, updatedAt: '2027-01-10T10:00:00.000Z' };
    expect(invalidateChangedTicketAbsenceReviews(config, [absence], [duplicate])).toBe(config);
  });
});
