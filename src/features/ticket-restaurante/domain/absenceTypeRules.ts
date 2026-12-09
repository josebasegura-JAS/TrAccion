import type { TicketAbsenceTypeRule } from './ticketRestauranteTypes';

export function normalizeAbsenceMotive(value: string): string {
  return value.trim().toUpperCase();
}

export function getUnconfiguredAbsenceMotives(
  rows: readonly { motivo: string }[],
  rules: readonly TicketAbsenceTypeRule[],
): string[] {
  const configured = new Set(rules.map((rule) => normalizeAbsenceMotive(rule.motivo)));
  return [...new Set(rows.map((row) => normalizeAbsenceMotive(row.motivo)))]
    .filter((motivo) => motivo && !configured.has(motivo))
    .sort((a, b) => a.localeCompare(b, 'es'));
}

export function applyAbsenceTypeRules<T extends { motivo: string; afectaTicket: boolean }>(
  rows: readonly T[],
  rules: readonly TicketAbsenceTypeRule[],
): T[] {
  const byMotive = new Map(rules.map((rule) => [normalizeAbsenceMotive(rule.motivo), rule.descuentaTicket]));
  return rows.map((row) => {
    const configured = byMotive.get(normalizeAbsenceMotive(row.motivo));
    return typeof configured === 'boolean' ? { ...row, afectaTicket: configured } : row;
  });
}
