import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../components/ui/Toast';
import { parseOutlookMsg, type ParsedMsgResult } from '../domain/especiales';
import { EspecialesPage } from './EspecialesPage';

vi.mock('../domain/especiales', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../domain/especiales')>();
  return { ...actual, parseOutlookMsg: vi.fn() };
});

vi.mock('../store/useEspecialesStore', () => {
  const state = {
    recipients: [
      { id: 'to-1', name: 'Persona ficticia', email: 'para@example.com', type: 'to', createdAt: '', updatedAt: '', deletedAt: null },
      { id: 'cc-1', name: 'Copia ficticia', email: 'copia@example.com', type: 'cc', createdAt: '', updatedAt: '', deletedAt: null },
    ],
    load: vi.fn(), createRecipientWithConcurrencyCheck: vi.fn(), updateRecipientWithConcurrencyCheck: vi.fn(), removeRecipientWithConcurrencyCheck: vi.fn(),
  };
  return { useEspecialesStore: () => state };
});

function parsed(evento: string): ParsedMsgResult {
  return { ok: true, hasMainData: true, data: { evento, subject: evento, body: '', htmlBody: '', senderName: '', senderEmail: '', date: '', fecha: '2026-12-15', hora: '23:00', enlace: '', intranetName: '', intranetParagraph: '', ruta: '' } };
}

function deferred() {
  let resolve!: (value: ParsedMsgResult) => void;
  const promise = new Promise<ParsedMsgResult>((finish) => { resolve = finish; });
  return { promise, resolve };
}

const originalTraccion = Object.getOwnPropertyDescriptor(window, 'traccion');

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  if (originalTraccion) Object.defineProperty(window, 'traccion', originalTraccion);
  else Reflect.deleteProperty(window, 'traccion');
});

function setup() {
  const createOutlookDraft = vi.fn(async () => ({ ok: true, message: 'Borrador abierto' }));
  Object.defineProperty(window, 'traccion', { configurable: true, value: { ...window.traccion, createOutlookDraft } });
  const { container } = render(<EspecialesPage />, { wrapper: ToastProvider });
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('No se encuentra el selector .msg');
  const select = (name: string) => fireEvent.change(input, { target: { files: [new File(['test'], name, { type: 'application/octet-stream' })] } });
  return { createOutlookDraft, select, eventInput: screen.getByPlaceholderText('Nombre del evento'), generate: screen.getByRole('button', { name: 'Generar borrador en Outlook' }) };
}

describe('revisión de comunicaciones especiales', () => {
  it('espera la importación vigente y no aplica una respuesta anterior fuera de orden', async () => {
    const first = deferred();
    const second = deferred();
    vi.mocked(parseOutlookMsg).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { select, eventInput, generate, createOutlookDraft } = setup();
    fireEvent.change(eventInput, { target: { value: 'Servicio anterior' } });
    expect(generate).toBeEnabled();
    select('primero.msg');
    expect(generate).toBeDisabled();
    select('segundo.msg');
    expect(generate).toBeDisabled();
    await act(async () => { second.resolve(parsed('Servicio vigente')); });
    expect(eventInput).toHaveValue('Servicio vigente');
    expect(generate).toBeEnabled();
    await act(async () => { first.resolve(parsed('Servicio descartado')); });
    expect(eventInput).toHaveValue('Servicio vigente');
    fireEvent.click(generate);
    await waitFor(() => expect(createOutlookDraft).toHaveBeenCalledWith(expect.objectContaining({
      subject: 'Servicio Especial Servicio vigente', to: ['para@example.com'], cc: ['copia@example.com'],
    })));
    expect(await screen.findByText('Borrador abierto en Outlook. El correo no se ha enviado.')).toBeInTheDocument();
  });

  it('limpiar invalida la importación pendiente y conserva la libreta de destinatarios', async () => {
    const pending = deferred();
    vi.mocked(parseOutlookMsg).mockReturnValueOnce(pending.promise);
    const { select, eventInput, generate } = setup();
    select('pendiente.msg');
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar formulario' }));
    await act(async () => { pending.resolve(parsed('Servicio que no debe volver')); });
    expect(eventInput).toHaveValue('');
    expect(generate).toBeDisabled();
    expect(screen.getAllByText('para@example.com').length).toBeGreaterThan(0);
  });
});
