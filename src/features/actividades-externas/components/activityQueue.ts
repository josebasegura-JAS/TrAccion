import type { ActividadExterna, ActividadExternaEstado } from '../domain/actividadExterna';

export type ActivityQueueFilter = 'todos' | 'porTramitar' | 'porResolver' | 'porComunicar' | 'historico' | ActividadExternaEstado;

export function activityCommunicationLabel(record: ActividadExterna): string {
  if (record.estado === 'pendiente' || record.estado === 'propuesta') return '—';
  return record.comunicacion === 'confirmada' ? 'Envío confirmado' : record.comunicacion === 'borrador' ? 'Borrador preparado' : 'Pendiente de comunicar';
}

export function matchesActivityQueue(record: ActividadExterna, filter: ActivityQueueFilter): boolean {
  switch (filter) {
    case 'todos': return true;
    case 'porTramitar': return matchesActivityQueue(record, 'porResolver') || matchesActivityQueue(record, 'porComunicar');
    case 'porResolver': return record.estado === 'pendiente' || record.estado === 'propuesta';
    case 'porComunicar': return record.estado !== 'pendiente' && record.estado !== 'propuesta' && record.comunicacion !== 'confirmada';
    case 'historico': return record.estado === 'rechazada_rrll' || record.estado === 'denegada';
    default: return record.estado === filter;
  }
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function filterActivityQueue(records: readonly ActividadExterna[], query: string, year: string, filter: ActivityQueueFilter): ActividadExterna[] {
  const search = normalize(query);
  return records.filter((record) =>
    matchesActivityQueue(record, filter)
    && (year === 'todos' || record.fechaSolicitud.startsWith(year))
    && normalize([record.nombre, record.empleado, record.actividad].join(' ')).includes(search)
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
