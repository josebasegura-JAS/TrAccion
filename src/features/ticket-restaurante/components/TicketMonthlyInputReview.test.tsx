import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TicketMonthlyInputReview } from './TicketMonthlyInputReview';

describe('revisión de entradas del pedido mensual', () => {
  afterEach(cleanup);

  const props = {
    orderPeriod: { year: 2027, month: 1 },
    visiblePeriod: { year: 2026, month: 12 },
    reviewed: false,
    onAlign: vi.fn(),
    onReviewChange: vi.fn(),
    onNext: vi.fn(),
  };

  it('vincula las ausencias de diciembre con el pedido de enero y exige confirmación explícita', () => {
    const onReviewChange = vi.fn();
    render(<TicketMonthlyInputReview {...props} kind="absencesReviewed" onReviewChange={onReviewChange} />);
    expect(screen.getByText('Pedido de Enero 2027')).toBeInTheDocument();
    expect(screen.getByText('Periodo de revisión: Diciembre 2026')).toBeInTheDocument();
    expect(onReviewChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Marcar ausencias como revisadas' }));
    expect(onReviewChange).toHaveBeenCalledWith('absencesReviewed', true);
  });

  it('no permite marcar la revisión mientras se consulta otro mes', () => {
    const onAlign = vi.fn();
    const onReviewChange = vi.fn();
    render(<TicketMonthlyInputReview {...props} kind="manutencionesReviewed" onAlign={onAlign} onReviewChange={onReviewChange} />);
    expect(screen.getByText('Periodo de revisión: Enero 2027')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Volver al periodo de revisión' }));
    expect(onAlign).toHaveBeenCalledTimes(1);
    expect(onReviewChange).not.toHaveBeenCalled();
  });

  it('bloquea el marcado mientras exista un borrador y permite solicitar su descarte', () => {
    const onDiscardPreview = vi.fn();
    const onReviewChange = vi.fn();
    render(<TicketMonthlyInputReview {...props} kind="manutencionesReviewed" visiblePeriod={props.orderPeriod} pendingInput onDiscardPreview={onDiscardPreview} onReviewChange={onReviewChange} />);
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar borrador' }));
    expect(onDiscardPreview).toHaveBeenCalledTimes(1);
    expect(onReviewChange).not.toHaveBeenCalled();
  });

  it('permite continuar a la siguiente entrada sin marcar automáticamente', () => {
    const onNext = vi.fn();
    const onReviewChange = vi.fn();
    render(<TicketMonthlyInputReview {...props} kind="manualDebtsReviewed" visiblePeriod={props.orderPeriod} onNext={onNext} onReviewChange={onReviewChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continuar al pedido' }));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onReviewChange).not.toHaveBeenCalled();
  });

  it('permite desmarcar una revisión y deshabilita el control durante el guardado', () => {
    const onReviewChange = vi.fn();
    const args = { ...props, kind: 'manutencionesReviewed' as const, visiblePeriod: props.orderPeriod, reviewed: true, onReviewChange };
    const { rerender } = render(<TicketMonthlyInputReview {...args} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onReviewChange).toHaveBeenCalledWith('manutencionesReviewed', false);
    rerender(<TicketMonthlyInputReview {...args} busy />);
    expect(screen.getByRole('checkbox')).toBeDisabled();
  });
});
