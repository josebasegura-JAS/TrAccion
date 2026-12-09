import { describe, expect, it } from 'vitest';
import { EMPTY_EMPLOYEE_DRAFT, type Employee } from '../../plantilla/domain/employee';
import type { SchoolHelpRecord } from '../domain/ayudaEscolar';
import { buildSchoolHelpRows, filterSchoolHelpRows } from './schoolHelpTracking';

function person(empleado: string, nombreApellidos: string, deletedAt: string | null = null): Employee {
  return { ...EMPTY_EMPLOYEE_DRAFT, empleado, nombreApellidos, deletedAt, dni: '', residenciaCast: '', residenciaEus: '', direccionTeletrabajo: '' };
}

function record(employeeId: string, archivedAt: string): SchoolHelpRecord {
  return { id: employeeId + archivedAt, employeeId, employeeName: '', senderName: '', senderEmail: '', subject: '', receivedAt: '', archivedAt,
    files: [{ originalName: 'a.pdf', savedName: 'a.pdf', savedPath: 'a.pdf' }] };
}

describe('seguimiento de documentación de Ayuda Escolar', () => {
  it('los contadores y filtros usan la misma población y excluyen bajas lógicas', () => {
    const people = [person('1', 'Ainhoa Pérez'), person('2', 'Iñaki'), person('3', 'Baja', '2026-01-01')];
    const records = [record('1', '2026-01-01'), record('1', '2026-12-01'), record('3', '2026-02-01'), record('99', '2026-01-01')];
    const rows = buildSchoolHelpRows(people, records);
    expect(rows).toHaveLength(2);
    expect(filterSchoolHelpRows(rows, 'received', 'perez').map(row => row.employee.empleado)).toEqual(['1']);
    expect(filterSchoolHelpRows(rows, 'pending', '').map(row => row.employee.empleado)).toEqual(['2']);
    expect(rows[0].latest?.archivedAt).toBe('2026-12-01');
    expect(rows[0].count).toBe(2);
    expect(rows[1].count).toBe(0);
  });
});
