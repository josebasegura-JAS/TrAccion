import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TICKET_RESTAURANT_CONFIG } from '../domain/ticketRestaurante';
import { TicketRestauranteAbsenceTypesPanel } from './TicketRestauranteAbsenceTypesPanel';

afterEach(cleanup);

describe('clasificación previa de ausencias importadas', () => {
  it('exige resolver todos los motivos nuevos antes de continuar, incluido No descuenta', async () => {
    const onSave = vi.fn(async () => {});
    render(<TicketRestauranteAbsenceTypesPanel absences={[]} config={DEFAULT_TICKET_RESTAURANT_CONFIG}
      pendingMotives={['ZZ1', 'ZZ2']} onSave={onSave} />);
    const save = screen.getByRole('button', { name: 'Guardar y continuar importación' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Descuenta ticket: ZZ1' }), { target: { value: 'false' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Descuenta ticket: ZZ2' }), { target: { value: 'true' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.arrayContaining([
      { motivo: 'ZZ1', descuentaTicket: false }, { motivo: 'ZZ2', descuentaTicket: true },
      { motivo: 'TEX', descuentaTicket: false },
    ])));
  });

  it('permite cancelar la importación pendiente sin guardar una regla implícita', () => {
    const onSave = vi.fn(async () => {});
    const onCancelImport = vi.fn();
    render(<TicketRestauranteAbsenceTypesPanel absences={[]} config={DEFAULT_TICKET_RESTAURANT_CONFIG}
      pendingMotives={['ZZ1']} onSave={onSave} onCancelImport={onCancelImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar importación' }));
    expect(onCancelImport).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });
});
