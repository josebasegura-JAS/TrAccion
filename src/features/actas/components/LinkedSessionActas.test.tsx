import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_ACTA_DRAFT, type Acta } from '../domain/acta';
import { LinkedSessionActas } from './LinkedSessionActas';

function makeActa(id: string, sourceSessionId: string | null, estado: Acta['estado'] = 'Pendiente de realizar'): Acta {
  return { ...EMPTY_ACTA_DRAFT, id, titulo: id, tipo: 'Comité', estado, sourceSessionId,
    fechaCreacion: '2026-12-01', createdAt: '2026-12-01', updatedAt: '2026-12-01', closedAt: null };
}

afterEach(cleanup);

describe('Actas vinculadas a una sesión', () => {
  it('muestra las actas abiertas y cerradas vinculadas por identificador, no por tipo o título', () => {
    const onOpen = vi.fn();
    const rows = [makeActa('Acta vinculada', 'session-1'), makeActa('Acta histórica', 'session-1', 'Cerrada'), makeActa('Otra sesión', 'session-2'), makeActa('Independiente', null)];
    render(<LinkedSessionActas actas={rows} sourceSessionId="session-1" historicalLoaded onOpen={onOpen} onReload={vi.fn()} />);
    expect(screen.getByText('Acta vinculada')).toBeInTheDocument();
    expect(screen.getByText('Acta histórica')).toBeInTheDocument();
    expect(screen.queryByText('Otra sesión')).not.toBeInTheDocument();
    expect(screen.queryByText('Independiente')).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Abrir acta' })[1]);
    expect(onOpen).toHaveBeenCalledWith(rows[1]);
  });
  it('no declara ausencia antes de consultar el histórico y permite reintentar', () => {
    const onReload = vi.fn();
    const props = { actas: [], sourceSessionId: 'session-1', onOpen: vi.fn(), onReload };
    const { rerender } = render(<LinkedSessionActas {...props} historicalLoaded={false} />);
    expect(screen.queryByText(/No consta un acta vinculada/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar consulta' }));
    expect(onReload).toHaveBeenCalledTimes(1);
    rerender(<LinkedSessionActas {...props} historicalLoaded />);
    expect(screen.getByText(/No consta un acta vinculada/)).toBeInTheDocument();
  });
});
