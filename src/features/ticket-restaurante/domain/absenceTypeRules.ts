import type { TicketAbsenceTypeRule } from './ticketRestauranteTypes';
import { normalizeTicketEmployeeNumber } from './ticketPeople';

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

type AbsenceDecision = {
  empleado: string;
  motivo: string;
  desde: string;
  hasta: string;
  afectaTicket: boolean;
  deletedAt?: string | null;
};

function decisionKey(row: AbsenceDecision): string {
  return JSON.stringify([normalizeTicketEmployeeNumber(row.empleado), normalizeAbsenceMotive(row.motivo), row.desde, row.hasta]);
}

/** Reimportar exactamente el mismo registro no debe borrar una decisión individual. */
export function preserveExistingAbsenceDecisions<T extends AbsenceDecision>(
  rows: readonly T[],
  existing: readonly AbsenceDecision[],
): T[] {
  const previous = new Map(existing.filter((row) => !row.deletedAt).map((row) => [decisionKey(row), row.afectaTicket]));
  return rows.map((row) => {
    const decision = previous.get(decisionKey(row));
    return typeof decision === 'boolean' ? { ...row, afectaTicket: decision } : row;
  });
}
