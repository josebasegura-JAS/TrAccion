import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TeletrabajoModalidadSelector } from './TeletrabajoModalidadSelector';
import { matchesIncidentFilter } from '../domain/incidentView';
import { buildPuestosByKey, buildSolicitudesByPeriodoPuestoCount } from '../domain/semaforo';
import { buildGruposCoberturaByIdMap } from '../domain/gruposCobertura';
import { EMPTY_TELETRABAJO_DRAFT, type TeletrabajoSolicitud } from '../domain/solicitud';

function solicitud(id: string, patch: Partial<TeletrabajoSolicitud> = {}): TeletrabajoSolicitud {
  return { ...EMPTY_TELETRABAJO_DRAFT, id, periodo: '2026-2027', fechaSolicitud: '2026-07-01',
    createdAt: '2026-07-01', updatedAt: '2026-07-01', deletedAt: null, ...patch };
}

afterEach(cleanup);

describe('contexto de revisión de teletrabajo', () => {
  it('cuenta solo el periodo mostrado y conserva la selección de modalidad', () => {
    const onChange = vi.fn();
    const rows = [
      solicitud('a'), solicitud('b', { modalidadTramitacion: 'extraordinaria' }),
      solicitud('c', { fechaSolicitud: '' }), solicitud('d', { periodo: '2025-2026' }),
      solicitud('e', { deletedAt: '2026-08-01' }),
    ];
    render(<TeletrabajoModalidadSelector modalidad="ordinaria" periodo="2026-2027" rows={rows} onChange={onChange} />);
    const group = within(screen.getByRole('group', { name: 'Modalidad de tramitación' }));
    expect(group.getByRole('button', { name: 'Campaña ordinaria (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(group.getByRole('button', { name: 'Sin clasificar (1)' })).toBeInTheDocument();
    fireEvent.click(group.getByRole('button', { name: 'Extraordinarias (1)' }));
    expect(onChange).toHaveBeenCalledWith('extraordinaria');
  });

  it('por resolver incluye pendientes y analizadas, no solicitudes resueltas', () => {
    const rows = (['pendiente', 'analizada', 'aprobada', 'denegada', 'desistida'] as const).map(estado => solicitud(estado, { estado }));
    const puestos = buildPuestosByKey([]);
    const grupos = buildGruposCoberturaByIdMap([]);
    const counts = buildSolicitudesByPeriodoPuestoCount([], puestos);
    expect(rows.filter(row => matchesIncidentFilter(row, 'porResolver', puestos, counts, new Map(), grupos)).map(row => row.estado)).toEqual(['pendiente', 'analizada']);
    expect(rows.filter(row => matchesIncidentFilter(row, 'denegadasDesistidas', puestos, counts, new Map(), grupos)).map(row => row.estado)).toEqual(['denegada', 'desistida']);
  });
});
