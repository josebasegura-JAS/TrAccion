import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployeeEditor } from './EmployeeEditor';
import { EMPTY_EMPLOYEE_DRAFT } from '../features/plantilla/domain/employee';
import { hydrateEmployee } from '../features/plantilla/domain/derived';

const m = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), remove: vi.fn(), clear: vi.fn(), close: vi.fn(), done: vi.fn(), lock: { status: 'acquired', isReadOnly: false, lockedBy: null, message: '' } }));
const store = { createWithConcurrencyCheck: m.create, updateWithConcurrencyCheck: m.update, removeWithConcurrencyCheck: m.remove };
vi.mock('../features/plantilla/store/useEmployeeStore', () => ({ useEmployeeStore: (selector: (state: typeof store) => unknown) => selector(store) }));
vi.mock('../services/useSharedRecordLock', () => ({ useSharedRecordLock: () => m.lock }));
vi.mock('../hooks/useEditorShortcuts', () => ({ useEditorShortcuts: vi.fn() }));
vi.mock('../hooks/useUnsavedChanges', () => ({ useUnsavedChanges: () => ({ requestClose: m.close, dialogNode: null }) }));
vi.mock('../hooks/useRecoverableDraft', () => ({ buildRecoverableDraftKey: (module: string, id: string) => module + ':' + id, useRecoverableDraft: () => ({ clearDraft: m.clear, dialogNode: null }) }));
vi.mock('./InlineSaveFeedback', () => ({ InlineSaveFeedback: () => null }));
vi.mock('./ModalDatabaseStatus', () => ({ ModalDatabaseStatus: () => null }));

const employee = hydrateEmployee({ ...EMPTY_EMPLOYEE_DRAFT, empleado: '100', nombreApellidos: 'Persona ficticia' }, null);
const save = () => screen.getByRole('button', { name: 'Guardar' });
const change = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const editor = (mode: 'create' | 'edit' = 'edit') => render(<EmployeeEditor mode={mode} employee={mode === 'edit' ? employee : null} onDone={m.done} />);
beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(m.lock, { status: 'acquired', isReadOnly: false, lockedBy: null, message: '' });
  m.create.mockResolvedValue({ ok: true, message: '' });
  m.update.mockResolvedValue({ ok: true, message: '' });
  m.remove.mockResolvedValue({ ok: true, message: '' });
});
afterEach(cleanup);
describe('T10A: editor de Plantilla', () => {
  it('requiere número de empleado y nombre no vacío', () => {
    editor('create');
    expect(save()).toBeDisabled();
    change(/^Empleado/, '100');
    change(/^Nombre y apellidos/, '   ');
    expect(save()).toBeDisabled();
    change(/^Nombre y apellidos/, 'Persona ficticia');
    expect(save()).toBeEnabled();
  });
  it('conserva borrador cuando falla el alta y limpia solo tras confirmación', async () => {
    m.create.mockResolvedValueOnce({ ok: false, message: 'Sin conexión' });
    editor('create');
    change(/^Empleado/, '200');
    change(/^Nombre y apellidos/, 'Persona nueva');
    fireEvent.click(save());
    await screen.findByText('Sin conexión');
    expect(screen.getByLabelText(/^Nombre y apellidos/)).toHaveValue('Persona nueva');
    expect(m.clear).not.toHaveBeenCalled();
    expect(m.done).not.toHaveBeenCalled();
    fireEvent.click(save());
    await waitFor(() => expect(m.done).toHaveBeenCalledTimes(1));
    expect(m.clear).toHaveBeenCalledTimes(1);
  });
  it('protege identificador y transmite versión original al editar', async () => {
    editor();
    expect(screen.getByLabelText(/^Empleado/)).toHaveAttribute('readonly');
    change(/^Correo electrónico/, 'test@example.invalid');
    fireEvent.click(save());
    await waitFor(() => expect(m.update).toHaveBeenCalledWith('100', expect.objectContaining({ email: 'test@example.invalid' }), JSON.stringify(employee)));
  });
  it('deshabilita campos, guardado y eliminación en consulta', () => {
    Object.assign(m.lock, { status: 'error', isReadOnly: true });
    editor();
    expect(save()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Eliminar' })).toBeDisabled();
    expect(screen.getByLabelText(/^Nombre y apellidos/)).toBeDisabled();
    fireEvent.click(save());
    expect(m.update).not.toHaveBeenCalled();
  });
  it('mantiene abierto el editor ante conflicto de eliminación', async () => {
    m.remove.mockResolvedValue({ ok: false, message: 'Conflicto' });
    editor();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    await screen.findByText('Conflicto');
    expect(m.remove).toHaveBeenCalledWith('100', JSON.stringify(employee));
    expect(m.done).not.toHaveBeenCalled();
    expect(m.clear).not.toHaveBeenCalled();
  });
  it('mantiene los cambios editados ante conflicto de versión', async () => {
    m.update.mockResolvedValue({ ok: false, message: 'Conflicto de versión' });
    editor();
    change(/^Nombre y apellidos/, 'Nombre corregido');
    fireEvent.click(save());
    await screen.findByText('Conflicto de versión');
    expect(screen.getByLabelText(/^Nombre y apellidos/)).toHaveValue('Nombre corregido');
    expect(m.done).not.toHaveBeenCalled();
  });
  it('F1 conserva el borrador ante recarga externa y bloquea mutaciones obsoletas', () => {
    const view = editor();
    change(/^Nombre y apellidos/, 'Mi borrador');
    view.rerender(<EmployeeEditor mode="edit" employee={{ ...employee, email: 'remote@example.invalid' }} onDone={m.done} />);
    expect(screen.getByLabelText(/^Nombre y apellidos/)).toHaveValue('Mi borrador');
    expect(save()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Eliminar' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('El registro ha cambiado');
    fireEvent.submit(save().closest('form')!);
    expect(m.update).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
  });
  it('F1 no reinicia el borrador si la recarga tiene contenido idéntico', async () => {
    const view = editor();
    change(/^Nombre y apellidos/, 'Mi borrador');
    view.rerender(<EmployeeEditor mode="edit" employee={{ ...employee }} onDone={m.done} />);
    expect(screen.getByLabelText(/^Nombre y apellidos/)).toHaveValue('Mi borrador');
    fireEvent.click(save());
    await waitFor(() => expect(m.update).toHaveBeenCalledWith('100', expect.objectContaining({ nombreApellidos: 'Mi borrador' }), JSON.stringify(employee)));
  });
  it('F1 rechaza segundo submit y eliminación mientras hay un guardado pendiente', async () => {
    let resolve!: (value: { ok: boolean; message: string }) => void;
    m.update.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    editor();
    const form = save().closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.remove).not.toHaveBeenCalled();
    expect(save()).toBeDisabled();
    resolve({ ok: false, message: 'Sin conexión' });
    await screen.findByText('Sin conexión');
    expect(save()).toBeEnabled();
  });
  it('F1 conserva borrador y permite reintentar ante rechazo inesperado', async () => {
    m.update.mockRejectedValueOnce(new Error('Fallo IPC'));
    editor();
    change(/^Nombre y apellidos/, 'Mi borrador');
    fireEvent.click(save());
    await screen.findByText('Fallo IPC');
    expect(save()).toBeEnabled();
    expect(screen.getByLabelText(/^Nombre y apellidos/)).toHaveValue('Mi borrador');
    expect(m.clear).not.toHaveBeenCalled();
  });
});
