import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TicketRestauranteSubviewNav, type TicketRestauranteSubview } from './TicketRestauranteSubviewNav';

describe('navegación de Ticket Restaurante', () => {
  afterEach(cleanup);

  const button = (name: string) => within(screen.getByRole('navigation', { name: 'Secciones de Ticket Restaurante' })).getByRole('button', { name, exact: true });

  it('muestra solo las tres áreas en el resumen y permite abrir cada una', () => {
    const onChange = vi.fn();
    render(<TicketRestauranteSubviewNav activeSubview={null} onChange={onChange} onOpenPrice={vi.fn()} onOpenRules={vi.fn()} />);
    expect(button('Gestión mensual')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button')).toHaveLength(3);
    fireEvent.click(button('Consultas e histórico'));
    expect(onChange).toHaveBeenLastCalledWith('computoCotizacion');
    fireEvent.click(button('Configuración'));
    expect(onChange).toHaveBeenLastCalledWith('personas');
  });

  it.each([
    ['computoMensual', 'Pedido mensual'],
    ['ausencias', 'Ausencias'],
    ['manutenciones', 'Manutenciones'],
    ['deudaManual', 'Deudas y ajustes'],
  ] as const)('conserva la navegación mensual para %s', (activeSubview, label) => {
    const onChange = vi.fn();
    render(<TicketRestauranteSubviewNav activeSubview={activeSubview} onChange={onChange} onOpenPrice={vi.fn()} onOpenRules={vi.fn()} />);
    expect(button(label)).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('button', { name: 'Cotización', exact: true })).not.toBeInTheDocument();
    fireEvent.click(button('Resumen mensual'));
    expect(onChange).toHaveBeenLastCalledWith(null);
    fireEvent.click(button('Gestión mensual'));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('separa cotización y balance sin alterar la vista seleccionada al pulsar su área', () => {
    const onChange = vi.fn();
    const props = { onChange, onOpenPrice: vi.fn(), onOpenRules: vi.fn() };
    const { rerender } = render(<TicketRestauranteSubviewNav activeSubview="computoCotizacion" {...props} />);
    fireEvent.click(button('Balance anual'));
    expect(onChange).toHaveBeenLastCalledWith('balanceAnual');
    rerender(<TicketRestauranteSubviewNav activeSubview="balanceAnual" {...props} />);
    expect(button('Balance anual')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(button('Consultas e histórico'));
    expect(onChange).toHaveBeenLastCalledWith('balanceAnual');
  });

  it.each([
    ['personas', 'Personas'],
    ['calendarios', 'Calendarios'],
    ['tiposAusencia', 'Tipos de ausencia'],
  ] as Array<[TicketRestauranteSubview, string]>)('mantiene accesibles las herramientas de configuración en %s', (activeSubview, label) => {
    const onChange = vi.fn();
    const onOpenPrice = vi.fn();
    const onOpenRules = vi.fn();
    render(<TicketRestauranteSubviewNav activeSubview={activeSubview} onChange={onChange} onOpenPrice={onOpenPrice} onOpenRules={onOpenRules} />);
    expect(button('Configuración')).toHaveAttribute('aria-pressed', 'true');
    expect(button(label)).toHaveAttribute('aria-current', 'page');
    fireEvent.click(button('Precio del ticket'));
    fireEvent.click(button('Reglas de cálculo'));
    expect(onOpenPrice).toHaveBeenCalledTimes(1);
    expect(onOpenRules).toHaveBeenCalledTimes(1);
    fireEvent.click(button('Gestión mensual'));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
