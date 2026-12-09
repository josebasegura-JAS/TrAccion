import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../../components/ui/Toast';
import type { TicketConfigUpdate } from '../store/useTicketRestauranteWriteActions';
import { CalculationPanel } from './TicketRestauranteCalculationPanel';
import { filterTicketOrderReviewRows, ticketOrderReviewReasons } from './ticketOrderReview';
import {
  calculateMonthlyTicketOrder,
  DEFAULT_TICKET_RESTAURANT_CONFIG,
  normalizeTicketRestaurantConfig,
  type TicketPersonCalculation,
  type TicketOrderMovement,
  type TicketRestaurantConfig,
} from '../domain/ticketRestaurante';

function movement(id: string, month: number, tickets: number): TicketOrderMovement {
  return { id, year: 2026, month, tickets, unitPrice: 10, amount: tickets * 10,
    date: '2026-12-15', empleado: '100', nombreApellidos: 'Persona de prueba',
    reason: id, observations: '', createdAt: '2026-12-15T10:00:00.000Z' };
}
function configuration(): TicketRestaurantConfig {
  return normalizeTicketRestaurantConfig({
    ...DEFAULT_TICKET_RESTAURANT_CONFIG,
    monthlyOrders: {
      '2026-12': { year: 2026, month: 12, orderedAt: '2026-12-01T10:00:00.000Z',
        rows: [{ empleado: '100', nombreApellidos: 'Persona de prueba', tickets: 12, unitPrice: 10, amount: 120 }],
        totalTickets: 12, totalAmount: 120 },
    },
    orderMovements: [movement('alta posterior', 12, 2), movement('devolución', 12, -1), movement('otro mes', 11, 100)],
  });
}
const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
beforeAll(() => Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() }));
afterAll(() => {
  if (originalScrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', originalScrollTo);
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
});
afterEach(() => { cleanup(); window.localStorage.clear(); });

describe('pedido registrado e histórico Ticket Restaurante', () => {
  it('conserva fotografía y movimientos con signo tras serializar y cambiar de año/precio', () => {
    const initial = configuration();
    const saved = JSON.stringify(initial.monthlyOrders);
    const restored = normalizeTicketRestaurantConfig(JSON.parse(JSON.stringify({ ...initial,
      importeTicket: 15, priceHistory: [...initial.priceHistory, { effectiveFrom: '2027-01-01', amount: 15 }],
    })));
    expect(JSON.stringify(restored.monthlyOrders)).toBe(saved);
    expect(restored.orderMovements?.map(({ tickets, amount }) => ({ tickets, amount })))
      .toEqual([{ tickets: 2, amount: 20 }, { tickets: -1, amount: -10 }, { tickets: 100, amount: 1000 }]);
    expect(restored.monthlyOrders?.['2027-12']).toBeUndefined();
    expect(initial.monthlyOrders?.['2026-12'].totalAmount).toBe(120);
  });

  it('recalcular no sobrescribe el pedido y suma solo movimientos del mes seleccionado', () => {
    const config = configuration();
    const onUpdateConfig = vi.fn(async () => ({ ok: true }));
    const calculation = calculateMonthlyTicketOrder([], [], [], config, 2026, 12);
    const props = {
      absences: [], calendars: [], calculation, config, mode: 'monthly' as const, month: 12, year: 2026,
      exportPayload: { title: 'Pedido', filename: 'pedido', columns: [], rows: calculation.rows },
      onUpdateConfig, onMonthChange: vi.fn(), onNextMonth: vi.fn(), onPreviousMonth: vi.fn(), onYearChange: vi.fn(),
    };
    const { rerender } = render(<CalculationPanel {...props} />, { wrapper: ToastProvider });
    expect(screen.getByText(/12 tickets en el pedido inicial · 2 movimiento\(s\) posterior\(es\) · total real 13/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar pedido realizado' })).not.toBeInTheDocument();
    rerender(<CalculationPanel {...props} calculation={{ ...calculation, totals: { ...calculation.totals, ticketsFinales: 99 } }} />);
    expect(screen.getByText(/total real 13/)).toBeInTheDocument();
    expect(onUpdateConfig).not.toHaveBeenCalled();
    expect(config.monthlyOrders?.['2026-12'].totalTickets).toBe(12);
  });

  it('confirma antes de eliminar un movimiento y conserva el pedido y los demás movimientos', async () => {
    const config = configuration();
    const concurrentMovement = movement('otro movimiento posterior', 12, 3);
    const latestConfig = { ...config, orderMovements: [...(config.orderMovements ?? []), concurrentMovement] };
    const persist = vi.fn();
    const onUpdateConfig = vi.fn(async (update: TicketConfigUpdate) => {
      persist(typeof update === 'function' ? update(latestConfig) : update);
      return { ok: true };
    });
    renderRegisteredOrder(config, onUpdateConfig);

    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar movimiento' })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Eliminar movimiento' });
    expect(dialog).toHaveTextContent(/alta posterior.*\+2 tickets/);
    expect(onUpdateConfig).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Eliminar movimiento' })[0]).toBeEnabled());
    expect(onUpdateConfig).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar movimiento' })[0]);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Eliminar movimiento' })).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(persist).toHaveBeenCalledWith(expect.objectContaining({
      monthlyOrders: config.monthlyOrders,
      orderMovements: [
        expect.objectContaining({ id: 'devolución' }),
        expect.objectContaining({ id: 'otro mes' }),
        concurrentMovement,
      ],
    })));
    expect(config.orderMovements).toHaveLength(3);
    expect(onUpdateConfig).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Movimiento eliminado del pedido.')).toBeInTheDocument();
  });

  it('conserva el movimiento y muestra el motivo cuando el guardado falla', async () => {
    const config = configuration();
    const onUpdateConfig = vi.fn(async () => ({ ok: false, message: 'El pedido ha cambiado en otro equipo.' }));
    renderRegisteredOrder(config, onUpdateConfig);

    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar movimiento' })[0]);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Eliminar movimiento' })).getByRole('button', { name: 'Eliminar' }));
    expect(await screen.findByText('El pedido ha cambiado en otro equipo.')).toBeInTheDocument();
    expect(screen.queryByText('Movimiento eliminado del pedido.')).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar' }));
    expect(await screen.findByText(/alta posterior/)).toBeInTheDocument();
    expect(screen.getByText(/total real 13/)).toBeInTheDocument();
  });
});

function renderRegisteredOrder(
  config: TicketRestaurantConfig,
  onUpdateConfig: (update: TicketConfigUpdate) => Promise<{ ok: boolean; message?: string }>,
) {
  const calculation = calculateMonthlyTicketOrder([], [], [], config, 2026, 12);
  return render(<CalculationPanel absences={[]} calendars={[]} calculation={calculation} config={config}
    mode="monthly" month={12} year={2026}
    exportPayload={{ title: 'Pedido', filename: 'pedido', columns: [], rows: calculation.rows }}
    onUpdateConfig={onUpdateConfig} onMonthChange={vi.fn()} onNextMonth={vi.fn()} onPreviousMonth={vi.fn()} onYearChange={vi.fn()} />, { wrapper: ToastProvider });
}

function reviewRow(empleado: string, nombreApellidos: string, overrides: Partial<TicketPersonCalculation> = {}): TicketPersonCalculation {
  return {
    empleado, nombreApellidos, nombre: nombreApellidos, apellido1: '', apellido2: '', dni: '12345678Z',
    puesto: 'Prueba', calendario: 'General', diasTeoricos: 20, diasSinTicket: 0, ausenciasMes: 0,
    hojasGastoMes: 0, deudaEntrante: 0, ausenciasAplicadas: 0, deudaPendiente: 0,
    ticketsFinales: 20, importe: 200, ausenciaIds: [], ausenciaDiasDescontados: {},
    deudaEntranteDetalle: [], deudaAplicadaDetalle: [], deudaPendienteDetalle: [], hojaGastoDetalle: [],
    ...overrides,
  };
}

describe('revisión del cálculo por incidencias', () => {
  const normal = reviewRow('100', 'Ana Normal');
  const debt = reviewRow('200', 'Beñat Deuda', { deudaPendiente: 2, ticketsFinales: 0, importe: 0 });
  const missing = reviewRow('300', 'Carmen DNI', { dni: '' });
  const excluded = reviewRow('400', 'David Excluido', { excludedFromOrder: true, ticketsFinales: 0, importe: 0 });
  const manual = reviewRow('500', 'Eva Manual', { manualEntry: true, ticketsFinales: 3, importe: 30 });
  const rows = [normal, debt, missing, excluded, manual];

  it('filtra sin modificar filas, incluye avisos de exportación y distingue la revisión de la población manual', () => {
    const suggested = new Set(['100']);
    const before = JSON.stringify(rows);
    expect(filterTicketOrderReviewRows(rows, suggested, 'exceptions').map((row) => row.empleado)).toEqual(['100', '200', '300', '400']);
    expect(filterTicketOrderReviewRows(rows, suggested, 'zero')).toEqual([debt]);
    expect(filterTicketOrderReviewRows(rows, suggested, 'missingDni')).toEqual([missing]);
    expect(filterTicketOrderReviewRows(rows, suggested, 'overrides')).toEqual([excluded]);
    expect(filterTicketOrderReviewRows(rows, suggested, 'all', 'benat')).toEqual([debt]);
    expect(ticketOrderReviewReasons(normal, true)).toEqual(['Revisar baja ENF/ACC']);
    expect(ticketOrderReviewReasons(reviewRow('600', 'Sin calendario', { calendario: 'Sin calendario', ticketsFinales: 0 }), false)).toContain('Sin calendario');
    expect(JSON.stringify(rows)).toBe(before);
  });

  it('muestra incidencias inicialmente, recupera todas las filas y registra el pedido completo solo tras confirmar', async () => {
    const config = normalizeTicketRestaurantConfig({ ...DEFAULT_TICKET_RESTAURANT_CONFIG, monthlyOrders: {}, orderMovements: [] });
    const baseCalculation = calculateMonthlyTicketOrder([], [], [], config, 2026, 12);
    const calculation = { ...baseCalculation, rows: [normal, debt, manual],
      totals: { ...baseCalculation.totals, personas: 3, ticketsFinales: 23, importe: 230 } };
    const persist = vi.fn();
    const onUpdateConfig = vi.fn(async (update: TicketConfigUpdate) => {
      persist(typeof update === 'function' ? update(config) : update);
      return { ok: true };
    });
    const props = {
      absences: [], calendars: [], calculation, config, mode: 'monthly' as const, month: 12, year: 2026,
      exportPayload: { title: 'Pedido', filename: 'pedido', columns: [], rows: calculation.rows },
      onUpdateConfig, onMonthChange: vi.fn(), onNextMonth: vi.fn(), onPreviousMonth: vi.fn(), onYearChange: vi.fn(),
    };
    render(<CalculationPanel {...props} />, { wrapper: ToastProvider });
    expect(screen.getByText('Beñat Deuda')).toBeInTheDocument();
    expect(screen.queryByText('Ana Normal')).not.toBeInTheDocument();
    expect(screen.getByText(/Mostrando 1 de 2 personas ordinarias/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver todas' }));
    expect(screen.getByText('Ana Normal')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar persona en el cálculo' }), { target: { value: 'benat' } });
    expect(screen.queryByText('Ana Normal')).not.toBeInTheDocument();
    expect(screen.getByText('Beñat Deuda')).toBeInTheDocument();
    const originalTraccion = window.traccion;
    const openTicketRestaurantLoadWorkbook = vi.fn(async () => ({ ok: true }));
    try {
      Object.defineProperty(window, 'traccion', { configurable: true, value: { ...originalTraccion, openTicketRestaurantLoadWorkbook } });
      fireEvent.click(screen.getByRole('button', { name: 'A cargar' }));
      await waitFor(() => expect(openTicketRestaurantLoadWorkbook).toHaveBeenCalledWith(expect.objectContaining({
        fileName: 'A_cargar_2026-12.xlsx',
        rows: [expect.objectContaining({ ceco: '100' }), expect.objectContaining({ ceco: '500' })],
      })));
    } finally {
      Object.defineProperty(window, 'traccion', { configurable: true, value: originalTraccion });
    }
    expect(onUpdateConfig).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pedido realizado' }));
    const dialog = screen.getByRole('dialog', { name: 'Confirmar pedido realizado' });
    expect(dialog).toHaveTextContent('23 tickets');
    expect(onUpdateConfig).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar pedido realizado' })).toBeEnabled());
    expect(onUpdateConfig).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pedido realizado' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Confirmar pedido realizado' })).getByRole('button', { name: 'Registrar pedido' }));
    await waitFor(() => expect(persist).toHaveBeenCalledWith(expect.objectContaining({
      monthlyOrders: { '2026-12': expect.objectContaining({ totalTickets: 23, totalAmount: 230,
        rows: [expect.objectContaining({ empleado: '100', tickets: 20 }), expect.objectContaining({ empleado: '200', tickets: 0 }), expect.objectContaining({ empleado: '500', tickets: 3 })],
      }) },
    })));
  });
});
