import { describe, expect, it } from 'vitest';
import type { ActividadExterna } from '../domain/actividadExterna';
import { activityCommunicationLabel, filterActivityQueue, matchesActivityQueue } from './activityQueue';

function record(id: string, estado: ActividadExterna['estado'], comunicacion: ActividadExterna['comunicacion'] = 'pendiente', patch: Partial<ActividadExterna> = {}): ActividadExterna {
  return { id, estado, comunicacion, empleado: id, nombre: 'Iñaki Pérez', email: '', actividad: 'Formación',
    fechaSolicitud: '2026-12-01', remunerada: false, motivoDenegacion: '', fechaResolucion: null,
    fechaComunicacion: null, createdAt: '2026-12-01', updatedAt: '2026-12-01', ...patch };
}

describe('bandeja de actividades externas', () => {
  const rows = [
    record('1', 'pendiente'), record('2', 'propuesta'), record('3', 'autorizada', 'borrador'),
    record('4', 'rechazada_rrll'), record('5', 'denegada', 'confirmada'), record('6', 'autorizada', 'confirmada'),
  ];

  it('incluye toda actuación pendiente sin confundir propuesta, resolución y comunicación', () => {
    expect(rows.filter(row => matchesActivityQueue(row, 'porTramitar')).map(row => row.id)).toEqual(['1', '2', '3', '4']);
    expect(rows.filter(row => matchesActivityQueue(row, 'porResolver')).map(row => row.id)).toEqual(['1', '2']);
    expect(rows.filter(row => matchesActivityQueue(row, 'porComunicar')).map(row => row.id)).toEqual(['3', '4']);
    expect(rows.filter(row => matchesActivityQueue(row, 'historico')).map(row => row.id)).toEqual(['4', '5']);
    expect(rows.filter(row => matchesActivityQueue(row, 'todos'))).toEqual(rows);
    expect(activityCommunicationLabel(rows[1])).toBe('—');
    expect(activityCommunicationLabel(rows[2])).toBe('Borrador preparado');
    expect(activityCommunicationLabel(rows[5])).toBe('Envío confirmado');
  });

  it('combina búsqueda sin tildes, año y trámite sin modificar los registros de origen', () => {
    const source = [record('1', 'pendiente'), record('2', 'propuesta', 'pendiente', { fechaSolicitud: '2025-12-01' }), record('3', 'autorizada', 'confirmada')];
    const before = JSON.stringify(source);
    expect(filterActivityQueue(source, '  inaki  ', '2026', 'porTramitar').map(row => row.id)).toEqual(['1']);
    expect(filterActivityQueue(source, 'formacion', 'todos', 'propuesta').map(row => row.id)).toEqual(['2']);
    expect(JSON.stringify(source)).toBe(before);
  });
});
