import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LotteryPhaseNav, SaveState, SectionShell } from './loteriaPage.helpers';
import { ActionButton } from '../../../components/ui/ActionButton';

afterEach(cleanup);

describe('SaveState', () => {
  it('no muestra un estado permanente cuando no hay cambios ni mensajes', () => {
    const { container } = render(<SaveState dirty={false} message="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('mantiene visible el aviso de cambios pendientes', () => {
    render(<SaveState dirty message="" />);
    expect(screen.getByText('Cambios sin guardar')).toBeInTheDocument();
  });

  it('no repite una confirmación rutinaria de guardado', () => {
    const { container } = render(
      <SaveState dirty={false} message="Cambios guardados. Excel de campaña actualizado." />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('mantiene visibles los problemas que requieren atención', () => {
    render(
      <SaveState
        dirty={false}
        message="No se ha podido actualizar el Excel de campaña: acceso denegado."
      />,
    );
    expect(screen.getByText(/No se ha podido actualizar el Excel/)).toBeInTheDocument();
  });

  it('mantiene los resultados puntuales que no son el guardado normal', () => {
    render(<SaveState dirty={false} message="Borrador de Outlook preparado." />);
    expect(screen.getByText('Borrador de Outlook preparado.')).toBeInTheDocument();
  });
});

describe('navegación de campaña', () => {
  it('permite cambiar de fase sin volver al resumen', () => {
    const onChange = vi.fn();
    render(<LotteryPhaseNav year={2026} activeSection="seguimiento" onChange={onChange} />);
    const nav = within(screen.getByRole('navigation', { name: 'Fases de Lotería' }));
    expect(nav.getByText('Campaña 2026')).toBeInTheDocument();
    expect(nav.getByRole('button', { name: 'Cobros' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(nav.getByRole('button', { name: 'Arqueos' }));
    expect(onChange).toHaveBeenLastCalledWith('arqueos');
    fireEvent.click(nav.getByRole('button', { name: 'Cierre' }));
    expect(onChange).toHaveBeenLastCalledWith('cierre');
    fireEvent.click(nav.getByRole('button', { name: 'Resumen' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('evita cambios de fase durante una operación de guardado', () => {
    const onChange = vi.fn();
    render(<LotteryPhaseNav year={2026} activeSection="octubre" disabled onChange={onChange} />);
    const nav = within(screen.getByRole('navigation', { name: 'Fases de Lotería' }));
    expect(nav.getByRole('button', { name: 'Cobros' })).toBeDisabled();
    fireEvent.click(nav.getByRole('button', { name: 'Cobros' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('no oculta un error de guardado aunque el borrador siga pendiente', () => {
    render(<SaveState dirty message="No se ha podido guardar la campaña." />);
    expect(screen.getByText('Cambios sin guardar')).toBeInTheDocument();
    expect(screen.getByText('No se ha podido guardar la campaña.')).toBeInTheDocument();
  });
});

it('SectionShell no elimina acciones específicas del contenido', () => {
  render(
    <SectionShell title="Arqueos" subtitle="Registro de caja" actions={<ActionButton variant="secondary">Consultar</ActionButton>}>
      <ActionButton variant="save">Guardar arqueo</ActionButton>
    </SectionShell>,
  );
  expect(screen.getByRole('button', { name: 'Guardar arqueo' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Consultar' })).toBeInTheDocument();
});
