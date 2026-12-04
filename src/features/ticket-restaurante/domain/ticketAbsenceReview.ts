import { filterTicketRestaurantAbsencesByMonth } from './ticketAbsences';
import { addMonths, parseIsoYearMonth } from './ticketDates';
import type { TicketRestaurantAbsence, TicketRestaurantConfig } from './ticketRestauranteTypes';

function sameAbsenceDetails(first: TicketRestaurantAbsence, second: TicketRestaurantAbsence): boolean {
  return first.empleado === second.empleado
    && first.nombreApellidos === second.nombreApellidos
    && first.desde === second.desde
    && first.hasta === second.hasta
    && first.motivo === second.motivo
    && first.totalDias === second.totalDias
    && first.afectaTicket === second.afectaTicket;
}

export function invalidateChangedTicketAbsenceReviews(
  config: TicketRestaurantConfig,
  previous: readonly TicketRestaurantAbsence[],
  next: readonly TicketRestaurantAbsence[],
): TicketRestaurantConfig {
  const activePrevious = new Map(previous.filter((row) => !row.deletedAt).map((row) => [row.id, row]));
  const activeNext = new Map(next.filter((row) => !row.deletedAt).map((row) => [row.id, row]));
  const changed: TicketRestaurantAbsence[] = [];

  for (const [id, row] of activePrevious) {
    const nextRow = activeNext.get(id);
    if (!nextRow || !sameAbsenceDetails(row, nextRow)) {
      changed.push(row);
      if (nextRow) changed.push(nextRow);
    }
  }
  for (const [id, row] of activeNext) {
    if (!activePrevious.has(id)) changed.push(row);
  }

  let reviews = config.workflowReviews;
  for (const [key, review] of Object.entries(config.workflowReviews ?? {})) {
    if (!review.absencesReviewed) continue;
    const order = parseIsoYearMonth(key);
    const period = addMonths(order.year, order.month, -1);
    if (filterTicketRestaurantAbsencesByMonth(changed, period.year, period.month).length > 0) {
      reviews = { ...reviews, [key]: { ...review, absencesReviewed: false } };
    }
  }
  return reviews === config.workflowReviews ? config : { ...config, workflowReviews: reviews };
}
