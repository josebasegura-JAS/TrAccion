import type { TicketPersonCalculation } from '../domain/ticketRestaurante';

export type TicketOrderReviewFilter = 'exceptions' | 'all' | 'suggestions' | 'debt' | 'zero' | 'overrides' | 'missingDni' | 'discounts';

/** Presentación únicamente: no modifica los cálculos, las filas ni su orden. */
export function ticketOrderReviewReasons(row: TicketPersonCalculation, suggested: boolean): string[] {
  const reasons: string[] = [];
  if (suggested) reasons.push('Revisar baja ENF/ACC');
  if (row.calendario === 'Sin calendario') reasons.push('Sin calendario');
  if (row.deudaPendiente > 0) reasons.push('Deuda pendiente');
  if (!row.excludedFromOrder && row.ticketsFinales === 0) reasons.push('Pedido a cero');
  if (row.excludedFromOrder) reasons.push('Exclusión registrada');
  if (row.manuallyAdjusted) reasons.push('Ajuste manual');
  if (!row.excludedFromOrder && row.ticketsFinales > 0 && !row.dni?.trim()) reasons.push('Falta DNI');
  return reasons;
}

function searchable(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').trim();
}

export function filterTicketOrderReviewRows(
  rows: readonly TicketPersonCalculation[],
  suggestedEmployees: ReadonlySet<string>,
  filter: TicketOrderReviewFilter,
  query = '',
): TicketPersonCalculation[] {
  const search = searchable(query);
  return rows.filter((row) => {
    if (row.manualEntry) return false;
    if (search && !searchable(`${row.empleado} ${row.nombreApellidos}`).includes(search)) return false;
    switch (filter) {
      case 'all': return true;
      case 'exceptions': return ticketOrderReviewReasons(row, suggestedEmployees.has(row.empleado)).length > 0;
      case 'suggestions': return suggestedEmployees.has(row.empleado);
      case 'debt': return row.deudaPendiente > 0;
      case 'zero': return row.ticketsFinales === 0 && !row.excludedFromOrder;
      case 'overrides': return Boolean(row.excludedFromOrder || row.manuallyAdjusted);
      case 'missingDni': return !row.excludedFromOrder && row.ticketsFinales > 0 && !row.dni?.trim();
      case 'discounts': return row.ausenciasAplicadas > 0 || row.hojasGastoMes > 0 || row.deudaEntrante > 0;
    }
  });
}
