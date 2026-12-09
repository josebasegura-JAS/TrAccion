import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable, type DataTableColumn } from './DataTable';

type ColumnId = 'name' | 'status' | 'actions';
type Row = { id: string; name: string; status: string };
const rows: Row[] = [{ id: '1', name: 'Persona ficticia', status: 'Pendiente' }];
const columns: DataTableColumn<Row, ColumnId>[] = [
  { id: 'name', header: 'Nombre', width: 180, accessor: row => row.name, sortable: true },
  { id: 'status', header: 'Estado', width: 120, accessor: row => row.status, sortable: true },
  { id: 'actions', header: 'Acciones', width: 100, isActionColumn: true, render: () => 'Detalle' },
];

// jsdom no implementa el desplazamiento de elementos. Reproducir su efecto
// sobre las coordenadas sin modificar DataTable ni las comprobaciones de teclado.
const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    writable: true,
    value(this: HTMLElement, x: number, y: number) {
      this.scrollLeft = x;
      this.scrollTop = y;
    },
  });
});

afterEach(() => {
  cleanup();
  if (originalScrollTo) {
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', originalScrollTo);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  }
});

describe('navegación accesible de DataTable', () => {
  it('permite reordenar por teclado conservando el foco y dejando fija la columna de acciones', () => {
    function Harness() {
      const [order, setOrder] = useState<ColumnId[] | null>(null);
      return <DataTable ariaLabel="Tabla de prueba" columns={columns} rows={rows}
        getRowId={row => row.id} sort={null} onSortChange={vi.fn()} columnWidths={{}}
        onColumnWidthChange={vi.fn()} columnOrder={order} onColumnOrderChange={setOrder}
        emptyMessage="Sin registros" />;
    }
    render(<Harness />);
    const region = screen.getByRole('region', { name: 'Tabla de prueba: desplazamiento' });
    expect(region).toHaveAttribute('tabindex', '0');
    const header = within(region).getByRole('columnheader', { name: /Nombre/ });
    header.focus();
    expect(header).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
    fireEvent.keyDown(header, { key: 'ArrowRight', altKey: true });
    const headers = within(region).getAllByRole('columnheader');
    expect(headers[0]).toHaveTextContent('Estado');
    expect(headers[1]).toHaveTextContent('Nombre');
    expect(headers[2]).toHaveTextContent('Acciones');
    expect(headers[1]).toHaveFocus();
    fireEvent.keyDown(headers[1], { key: 'ArrowRight', altKey: true });
    expect(within(region).getAllByRole('columnheader')[2]).toHaveTextContent('Acciones');
  });

  it('mantiene el ajuste de anchura por teclado independiente del cambio de orden', () => {
    const changeWidth = vi.fn();
    const changeOrder = vi.fn();
    render(<DataTable ariaLabel="Tabla de prueba" columns={columns} rows={rows}
      getRowId={row => row.id} sort={null} onSortChange={vi.fn()} columnWidths={{}}
      onColumnWidthChange={changeWidth} onColumnOrderChange={changeOrder} emptyMessage="Sin registros" />);
    const separator = screen.getByRole('separator', { name: 'Redimensionar columna Nombre' });
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(changeWidth).toHaveBeenCalledWith('name', 196);
    expect(changeOrder).not.toHaveBeenCalled();
  });
});
