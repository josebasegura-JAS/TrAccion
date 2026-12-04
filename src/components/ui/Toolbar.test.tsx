import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionButton } from './ActionButton';
import { FilterSelect } from './FilterSelect';
import { SearchField } from './SearchField';
import { Toolbar } from './Toolbar';

describe('Toolbar', () => {
  afterEach(cleanup);

  it('conserva los filtros y acciones como grupos flexibles y operativos', () => {
    const onSearch = vi.fn();
    const onClear = vi.fn();
    const onFilter = vi.fn();
    const onAdd = vi.fn();

    render(
      <Toolbar
        data-testid="toolbar"
        filters={
          <>
            <SearchField aria-label="Buscar personas" value="Ana" onChange={onSearch} onClear={onClear} />
            <FilterSelect aria-label="Estado" options={['Activo', 'Inactivo']} value="Activo" onChange={onFilter} />
          </>
        }
        actions={<ActionButton variant="add" onClick={onAdd}>Nueva persona</ActionButton>}
      />,
    );

    const toolbar = screen.getByTestId('toolbar');
    expect(toolbar).toHaveClass('flex-wrap');
    expect(toolbar.firstElementChild).toHaveClass('min-w-0', 'flex-wrap', 'flex-[1_1_24rem]');
    expect(toolbar.lastElementChild).toHaveClass('min-w-0', 'max-w-full', 'flex-wrap');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar personas' }), { target: { value: 'Ane' } });
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Estado' }), { target: { value: 'Inactivo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Nueva persona' }));

    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onFilter).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('no reserva un grupo vacío si solo hay filtros o solo acciones', () => {
    const { rerender } = render(<Toolbar data-testid="toolbar" filters={<span>Filtros</span>} />);
    expect(screen.getByTestId('toolbar').children).toHaveLength(1);
    expect(screen.getByText('Filtros')).toBeInTheDocument();

    rerender(<Toolbar data-testid="toolbar" actions={<ActionButton variant="add" />} />);
    expect(screen.getByTestId('toolbar').children).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Añadir' })).toBeInTheDocument();
    expect(screen.queryByText('Filtros')).not.toBeInTheDocument();
  });
});
