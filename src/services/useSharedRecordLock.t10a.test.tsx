import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSharedRecordLock } from './useSharedRecordLock';
import { markSharedEditingActive, markSharedEditingInactive } from './sharedEditingActivity';
vi.mock('./persistence', () => ({ clearPersistenceBusy: vi.fn(), publishPersistenceBusy: vi.fn(), waitForNextPaint: async () => undefined }));
vi.mock('./sharedEditingActivity', () => ({ markSharedEditingActive: vi.fn(), markSharedEditingInactive: vi.fn() }));
const payload = { module: 'plantilla', recordId: 't10a-fixture' };
const acquired = { ok: true, status: 'acquired', lock: null, message: 'Adquirido' };
const temporary = { ok: false, status: 'error', lock: null, message: 'Base ocupada temporalmente' };
const acquire = vi.fn(), heartbeat = vi.fn(), release = vi.fn();
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  acquire.mockResolvedValue(acquired);
  heartbeat.mockResolvedValue(acquired);
  release.mockResolvedValue({ ok: true, status: 'released' });
  vi.stubGlobal('traccion', { acquireRecordLock: acquire, heartbeatRecordLock: heartbeat, releaseRecordLock: release });
});
afterEach(async () => {
  cleanup();
  await advance(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe('T10A: bloqueo de edición y renovación', () => {
  it('no solicita bloqueo en un editor desactivado', async () => {
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: false }));
    await advance(0);
    expect(view.result.current.status).toBe('idle');
    expect(acquire).not.toHaveBeenCalled();
  });
  it('impide editar si falta el IPC', () => {
    vi.stubGlobal('traccion', undefined);
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: true }));
    expect(view.result.current).toMatchObject({ status: 'error', isReadOnly: true });
  });
  it('mantiene modo consulta si otro usuario tiene el bloqueo', async () => {
    acquire.mockResolvedValue({ ok: false, status: 'locked', lock: { ownerName: 'Persona A', machineName: 'Equipo A' }, message: 'Ocupado' });
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: true }));
    await advance(0);
    expect(view.result.current).toMatchObject({ status: 'locked', isReadOnly: true });
    expect(view.result.current.message).toContain('Persona A@Equipo A');
    await advance(20000);
    expect(heartbeat).not.toHaveBeenCalled();
  });
  it('reintenta bloqueo temporal y solo habilita edición tras adquirirlo', async () => {
    acquire.mockResolvedValueOnce(temporary);
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: true }));
    await advance(0);
    expect(view.result.current.isReadOnly).toBe(true);
    await advance(300);
    expect(acquire).toHaveBeenCalledTimes(2);
    expect(view.result.current).toMatchObject({ status: 'acquired', isReadOnly: false });
    expect(markSharedEditingActive).toHaveBeenCalledWith(payload.module, payload.recordId);
  });
  it('tolera un fallo temporal de renovación y bloquea tras dos consecutivos', async () => {
    heartbeat.mockResolvedValue(temporary);
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: true }));
    await advance(0);
    await advance(20000);
    expect(view.result.current.isReadOnly).toBe(false);
    await advance(20000);
    expect(view.result.current).toMatchObject({ status: 'error', isReadOnly: true });
    expect(markSharedEditingInactive).toHaveBeenCalledWith(payload.module, payload.recordId);
    await advance(20000);
    expect(heartbeat).toHaveBeenCalledTimes(2);
  });
  it('reinicia contador de fallos cuando se recupera la renovación', async () => {
    heartbeat.mockResolvedValueOnce(temporary).mockResolvedValueOnce(acquired).mockResolvedValueOnce(temporary);
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: true }));
    await advance(0);
    await advance(60000);
    expect(view.result.current).toMatchObject({ status: 'acquired', isReadOnly: false });
  });
  it('desactiva edición inmediatamente ante error de transporte no temporal', async () => {
    heartbeat.mockRejectedValue(new Error('timeout'));
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: true }));
    await advance(0);
    await advance(20000);
    expect(view.result.current).toMatchObject({ status: 'error', isReadOnly: true });
    expect(view.result.current.message).toContain('timeout');
  });
  it('F1 no habilita edición hasta recibir la adquisición, tampoco al cambiar de registro', async () => {
    let resolve!: (value: typeof acquired) => void;
    acquire.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const view = renderHook(({ recordId }) => useSharedRecordLock({ ...payload, recordId, enabled: true }), { initialProps: { recordId: payload.recordId } });
    await advance(0);
    expect(view.result.current.isReadOnly).toBe(true);
    await act(async () => { resolve(acquired); });
    expect(view.result.current.isReadOnly).toBe(false);
    acquire.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    view.rerender({ recordId: 'otro-registro' });
    expect(view.result.current.isReadOnly).toBe(true);
    await advance(0);
    await act(async () => { resolve(acquired); });
    expect(view.result.current.isReadOnly).toBe(false);
  });
  it('F1 no solapa renovaciones y no reactiva edición tras una respuesta tardía', async () => {
    let resolve!: (value: typeof acquired) => void;
    heartbeat.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const view = renderHook(() => useSharedRecordLock({ ...payload, enabled: true }));
    await advance(0);
    await advance(20000);
    expect(heartbeat).toHaveBeenCalledTimes(1);
    await advance(20000);
    expect(heartbeat).toHaveBeenCalledTimes(1);
    expect(view.result.current.isReadOnly).toBe(true);
    await act(async () => { resolve(acquired); });
    expect(view.result.current.isReadOnly).toBe(true);
    view.unmount();
    await advance(0);
    expect(release).toHaveBeenCalledWith(payload);
  });
});
