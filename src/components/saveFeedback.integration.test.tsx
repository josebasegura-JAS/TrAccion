import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistenceFeedback } from '../services/persistenceFeedback';
import { GlobalBusyIndicator } from './GlobalBusyIndicator';
import { InlineSaveFeedback } from './InlineSaveFeedback';

const feedback = vi.hoisted(() => ({
  listeners: new Set<(event: PersistenceFeedback) => void>(),
  latest: null as PersistenceFeedback | null,
}));

vi.mock('../services/persistence', () => ({
  isPersistenceFeedbackSilent: (event: PersistenceFeedback) => event.visibility === 'silent',
  subscribeToPersistenceFeedback: (listener: (event: PersistenceFeedback) => void) => {
    feedback.listeners.add(listener);
    if (feedback.latest) listener(feedback.latest);
    return () => feedback.listeners.delete(listener);
  },
}));

let sequence = 0;
function emit(kind: PersistenceFeedback['kind'], key: string, extra: Partial<PersistenceFeedback> = {}) {
  const event: PersistenceFeedback = {
    kind, key, message: kind === 'error' ? 'No se ha podido guardar' : 'Guardando cambios…',
    updatedAt: String(++sequence), ...extra,
  };
  feedback.latest = event;
  act(() => { feedback.listeners.forEach((listener) => listener(event)); });
}

describe('feedback de guardado compartido', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    feedback.latest = null;
  });

  afterEach(() => {
    cleanup();
    feedback.listeners.clear();
    feedback.latest = null;
    vi.useRealTimers();
  });

  it('retira el éxito anterior al empezar otra operación y al recibir un error', () => {
    render(<InlineSaveFeedback />);
    emit('saved', 'tareas');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
    emit('saving', 'tareas');
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
    emit('saved', 'tareas');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
    emit('error', 'tareas');
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
  });

  it('no repite un éxito histórico al montar otra pantalla', () => {
    emit('saved', 'plantilla');
    render(<InlineSaveFeedback />);
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
    emit('saved', 'plantilla');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });

  it('el indicador global no repite éxitos históricos, pero sí muestra un resultado nuevo', () => {
    emit('saved', 'plantilla');
    render(<GlobalBusyIndicator />);
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
    emit('saving', 'plantilla');
    emit('saved', 'plantilla');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });

  it('solo confirma al finalizar los guardados solapados observados y no duplica el éxito global', () => {
    render(<><InlineSaveFeedback /><GlobalBusyIndicator /></>);
    emit('saving', 'a');
    emit('saving', 'b');
    emit('saved', 'a');
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
    emit('saved', 'b');
    expect(screen.getAllByText('Guardado')).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1800); });
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
  });

  it('no confirma un lote solapado que contiene un fallo', () => {
    render(<InlineSaveFeedback />);
    emit('saving', 'a');
    emit('saving', 'b');
    emit('error', 'a');
    emit('saved', 'b');
    expect(screen.queryByText('Guardado')).not.toBeInTheDocument();
    emit('saving', 'a');
    emit('saved', 'a');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });

  it('conserva un error mientras otra operación termina y permite reintentar la misma clave', () => {
    render(<GlobalBusyIndicator />);
    emit('saving', 'a');
    emit('error', 'a', { category: 'conflict' });
    expect(screen.getByRole('alert')).toHaveTextContent('No se ha podido guardar');
    emit('saving', 'b');
    emit('saved', 'b');
    expect(screen.getByRole('alert')).toHaveTextContent('No se ha sobrescrito la versión de otra persona.');
    emit('saving', 'a');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    emit('saved', 'a');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });

  it('respeta la ventana del error y los eventos silenciosos sin perder una operación pendiente', () => {
    render(<GlobalBusyIndicator />);
    emit('error', 'a');
    emit('saving', 'b', { visibility: 'silent' });
    expect(screen.getByRole('alert')).toHaveTextContent('El cambio no se ha guardado.');
    emit('saving', 'c');
    act(() => { vi.advanceTimersByTime(7000); });
    expect(screen.getByRole('alert')).toHaveTextContent('Hay operaciones pendientes de confirmación…');
    emit('saved', 'c');
    expect(screen.getByText('Guardado')).toBeInTheDocument();
  });
});
