import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ load: vi.fn(), navigate: vi.fn(), search: vi.fn() }));
vi.mock('../features/tareas/store/useTaskStore', () => ({ useTaskStore: (select: (state: unknown) => unknown) => select({ tasks: [], historicalTasksLoaded: true, loadHistoricalTasks: mocks.load }) }));
vi.mock('../features/comite/store/useCommitteeSessionStore', () => ({ useCommitteeSessionStore: (select: (state: unknown) => unknown) => select({ sessions: [], hasLoadedHistoricalSessions: true, loadHistoricalSessions: mocks.load }) }));
vi.mock('../features/paritaria/store/useParitariaSessionStore', () => ({ useParitariaSessionStore: (select: (state: unknown) => unknown) => select({ sessions: [], hasLoadedHistoricalSessions: true, loadHistoricalSessions: mocks.load }) }));
vi.mock('../services/globalSearch', () => ({
  MIN_GLOBAL_SEARCH_FREE_TEXT_LENGTH: 3,
  getParsedSearchSummary: () => [],
  getResultYearLabel: (year: number) => String(year),
  searchTraccion: mocks.search,
}));
import { GlobalSearch } from './GlobalSearch';
const result = (id: string, title: string) => ({ id, recordId: id, title, module: 'Tareas', moduleView: 'tareas', year: 2026, date: '2026-01-01', subtitle: '', matchReason: 'Coincidencia', status: 'Abierto', score: 120 });
afterEach(() => { cleanup(); vi.clearAllMocks(); window.localStorage.clear(); });
describe('G4 global search', () => {
  it('opens the selected visible result using arrows and Enter', async () => {
    mocks.search.mockReturnValue([result('one', 'Primera tarea'), result('two', 'Segunda tarea')]);
    render(<GlobalSearch onNavigate={mocks.navigate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Buscar en TrAcción' }));
    const input = screen.getByRole('textbox', { name: 'Texto de búsqueda' });
    fireEvent.change(input, { target: { value: 'tarea' } });
    await waitFor(() => expect(screen.getByText('Segunda tarea')).toBeInTheDocument());
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByText('Segunda tarea').closest('button')).toHaveAttribute('data-search-selected', 'true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(mocks.navigate).toHaveBeenCalledWith({ view: 'tareas', recordId: 'two' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('traps keyboard focus and restores it when closing', () => {
    render(<GlobalSearch onNavigate={mocks.navigate} />);
    const trigger = screen.getByRole('button', { name: 'Buscar en TrAcción' });
    trigger.focus();
    fireEvent.click(trigger);
    const input = screen.getByRole('textbox', { name: 'Texto de búsqueda' });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Teletrabajo' })).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(trigger).toHaveFocus();
  });
});
