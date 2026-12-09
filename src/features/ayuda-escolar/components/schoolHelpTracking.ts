import type { Employee } from '../../plantilla/domain/employee';
import { normalizePersonName, type SchoolHelpRecord } from '../domain/ayudaEscolar';

export type SchoolHelpFilter = 'received' | 'pending' | 'all';
export type SchoolHelpRow = { employee: Employee; latest: SchoolHelpRecord | undefined; count: number };

export function buildSchoolHelpRows(employees: readonly Employee[], records: readonly SchoolHelpRecord[]): SchoolHelpRow[] {
  const byEmployee = new Map<string, { latest: SchoolHelpRecord; count: number }>();
  for (const record of records) {
    const current = byEmployee.get(record.employeeId);
    byEmployee.set(record.employeeId, {
      latest: !current || record.archivedAt > current.latest.archivedAt ? record : current.latest,
      count: (current?.count ?? 0) + record.files.length,
    });
  }
  return employees.filter((employee) => !employee.deletedAt).map((employee) => ({
    employee, latest: byEmployee.get(employee.empleado)?.latest, count: byEmployee.get(employee.empleado)?.count ?? 0,
  }));
}

export function filterSchoolHelpRows(rows: readonly SchoolHelpRow[], filter: SchoolHelpFilter, query: string): SchoolHelpRow[] {
  const normalized = normalizePersonName(query);
  return rows.filter((row) =>
    (filter === 'all' || (filter === 'received' ? Boolean(row.latest) : !row.latest))
    && (!query.trim() || [row.employee.empleado, row.employee.nombreApellidos, row.employee.email ?? ''].some((value) =>
      value.toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))
      || (normalized.length > 0 && normalizePersonName(value).includes(normalized)),
    )),
  );
}
