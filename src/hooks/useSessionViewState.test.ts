import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useSessionViewState } from './useSessionViewState';

afterEach(cleanup);

describe('preferencias de vista durante la sesión', () => {
  it('recupera la preferencia al volver al módulo, sin conservar componentes montados', () => {
    const first = renderHook(() => useSessionViewState<number>('test.plantilla.pageSize', 10));
    expect(first.result.current[0]).toBe(10);
    act(() => first.result.current[1](50));
    first.unmount();
    const second = renderHook(() => useSessionViewState<number>('test.plantilla.pageSize', 10));
    expect(second.result.current[0]).toBe(50);
    act(() => second.result.current[1](10));
    second.unmount();
    const reset = renderHook(() => useSessionViewState<number>('test.plantilla.pageSize', 10));
    expect(reset.result.current[0]).toBe(10);
  });

  it('aísla preferencias entre módulos y conserva valores falsos y vacíos', () => {
    const first = renderHook(() => useSessionViewState<boolean>('test.tareas.attention', true));
    act(() => first.result.current[1](false));
    first.unmount();
    const second = renderHook(() => useSessionViewState<boolean>('test.tareas.attention', true));
    const other = renderHook(() => useSessionViewState<boolean>('test.otro.attention', true));
    expect(second.result.current[0]).toBe(false);
    expect(other.result.current[0]).toBe(true);
    const text = renderHook(() => useSessionViewState<string>('test.tareas.responsible', 'todos'));
    act(() => text.result.current[1](''));
    text.unmount();
    expect(renderHook(() => useSessionViewState<string>('test.tareas.responsible', 'todos')).result.current[0]).toBe('');
  });
});
