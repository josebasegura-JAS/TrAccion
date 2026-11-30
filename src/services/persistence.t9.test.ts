import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyConfirmedPersistedRecord, hydrateLocalStorageFromSqlite, readHydrationMetadata, applyPersistedRecordsSnapshotToLocalStorage, writeRendererStorageCache, writeSharedStorageItemsAtomicallyAsync, writeSharedStorageItemAsync, readStorageItem } from './persistence';
import { SQLITE_HYDRATION_METADATA_KEY, SQLITE_RECORD_METADATA_KEY } from './persistenceKeys';
import { publishDatabaseStatus } from './databaseStatus';
import { resetDatabaseConnectivityBlock, publishDatabaseConnectivityBlock } from './editingAvailability';

const key = 'traccion.v1.actividadesExternas.records';
const second = 'traccion.v1.ayuda-escolar.records';
const stamp = '2026-01-01T00:00:00.000Z';
const status = { ready: true, phase: 'active', isDefaultPath: false, path: 'fixture.sqlite' } as TraccionDatabaseStatus;
const record = { key, value: '[{"id":"a"}]', updatedAt: stamp };
const snapshot = { status, records: [record], latestUpdatedAt: stamp, refreshToken: 'refresh-a' } as TraccionPersistedRecordsSnapshot;
const load = vi.fn(), light = vi.fn(), token = vi.fn(), get = vi.fn(), save = vi.fn(), batch = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('MODE', 'production');
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetDatabaseConnectivityBlock();
  publishDatabaseStatus(status);
  load.mockResolvedValue(snapshot);
  light.mockResolvedValue(snapshot);
  token.mockResolvedValue({ status, latestUpdatedAt: stamp, refreshToken: 'refresh-a' });
  get.mockResolvedValue({ status, record: null });
  save.mockResolvedValue({ status, ok: true, currentUpdatedAt: 'next' });
  batch.mockResolvedValue({ status, ok: true, currentUpdatedAt: 'next' });
  vi.stubGlobal('traccion', { loadPersistedRecords: load, loadPersistedRecordsForHydration: light, getPersistedRecordsToken: token, getPersistedRecord: get, saveLocalStorageRecordIfUnchanged: save, saveLocalStorageRecordsIfUnchanged: batch });
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 1; });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetDatabaseConnectivityBlock();
  publishDatabaseStatus(null);
  window.localStorage.clear();
  window.sessionStorage.clear();
});
describe('T9: hidratación y escritura compartida en modo producción simulado', () => {
  it('rehidrata arranque frío aunque sobrevivan metadatos del arranque anterior', async () => {
    window.localStorage.setItem(SQLITE_HYDRATION_METADATA_KEY, JSON.stringify({ lastUpdatedAt: stamp, sqlitePath: status.path, refreshToken: 'refresh-a', strategy: 'sqlite' }));
    expect((await hydrateLocalStorageFromSqlite()).status).toBe('hydrated-from-sqlite');
    expect(token).not.toHaveBeenCalled();
    expect(light).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
    expect(readStorageItem(key)).toBe(record.value);
    expect(window.localStorage.getItem(key)).toBeNull();
  });
  it('omite lectura completa únicamente si existe caché y coincide token', async () => {
    applyPersistedRecordsSnapshotToLocalStorage(snapshot);
    expect((await hydrateLocalStorageFromSqlite()).status).toBe('hydrated-from-sqlite');
    expect(token).toHaveBeenCalledTimes(1);
    expect(light).not.toHaveBeenCalled();
  });
  it.each(['token', 'path'])('rehidrata si cambia %s', async change => {
    applyPersistedRecordsSnapshotToLocalStorage(snapshot);
    token.mockResolvedValue({ status: change === 'path' ? { ...status, path: 'other.sqlite' } : status, refreshToken: change === 'token' ? 'refresh-b' : 'refresh-a', latestUpdatedAt: stamp });
    expect((await hydrateLocalStorageFromSqlite()).status).toBe('hydrated-from-sqlite');
    expect(light).toHaveBeenCalledTimes(1);
  });
  it('no siembra una base vacía con datos locales antiguos', async () => {
    window.localStorage.setItem(key, record.value);
    window.sessionStorage.setItem(second, '[]');
    window.localStorage.setItem('visual.preference', 'keep');
    light.mockResolvedValue({ ...snapshot, records: [] });
    expect((await hydrateLocalStorageFromSqlite()).status).toBe('hydrated-from-sqlite');
    expect(readStorageItem(key)).toBeNull();
    expect(readStorageItem(second)).toBeNull();
    expect(window.localStorage.getItem(key)).toBeNull();
    expect(window.localStorage.getItem('visual.preference')).toBe('keep');
    expect(save).not.toHaveBeenCalled();
    expect(batch).not.toHaveBeenCalled();
  });
  it('descarta caché anterior si el valor autoritativo es JSON corrupto', () => {
    writeRendererStorageCache(key, record.value);
    expect(applyPersistedRecordsSnapshotToLocalStorage({ ...snapshot, records: [{ ...record, value: '{' }] })).toMatchObject({ removed: 1, applied: 0 });
    expect(readStorageItem(key)).toBeNull();
    expect(readHydrationMetadata()?.refreshToken).toBe('refresh-a');
  });
  it('no aplica snapshot recibido desde una base local por defecto', async () => {
    light.mockResolvedValue({ ...snapshot, status: { ...status, isDefaultPath: true } });
    expect((await hydrateLocalStorageFromSqlite()).status).toBe('sqlite-unavailable');
    expect(readStorageItem(key)).toBeNull();
  });
  it('bloquea guardados durante recuperación aunque el último estado fuera activo', async () => {
    publishDatabaseConnectivityBlock(true, 'Reconectando', 'heartbeat');
    expect(await writeSharedStorageItemAsync(key, '[]')).toMatchObject({ ok: false });
    expect(save).not.toHaveBeenCalled();
  });
  it('actualiza caché y tokens de ambos registros tras confirmar lote', async () => {
    const records = [{ key, value: '[]' }, { key: second, value: '[]' }];
    expect(await writeSharedStorageItemsAtomicallyAsync(records)).toMatchObject({ ok: true, updatedAt: 'next' });
    expect(batch).toHaveBeenCalledWith(records.map(r => ({ ...r, expectedUpdatedAt: null })));
    expect(readStorageItem(key)).toBe('[]');
    expect(readStorageItem(second)).toBe('[]');
    expect(JSON.parse(window.localStorage.getItem(SQLITE_RECORD_METADATA_KEY)!)).toMatchObject({ [key]: 'next', [second]: 'next' });
  });
  it('no actualiza ninguno de los registros si falla el lote', async () => {
    applyPersistedRecordsSnapshotToLocalStorage(snapshot);
    batch.mockResolvedValue({ status, ok: false, message: 'conflicto' });
    expect(await writeSharedStorageItemsAtomicallyAsync([{ key, value: '[]' }, { key: second, value: '[]' }])).toMatchObject({ ok: false });
    expect(readStorageItem(key)).toBe(record.value);
    expect(readStorageItem(second)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(SQLITE_RECORD_METADATA_KEY)!)[key]).toBe(stamp);
  });
  it('rechaza lote mixto de preferencias y datos compartidos', async () => {
    expect(await writeSharedStorageItemsAtomicallyAsync([{ key, value: '[]' }, { key: 'visual.preference', value: 'x' }])).toMatchObject({ ok: false });
    expect(batch).not.toHaveBeenCalled();
  });
  it('F2 uses session cache for OCC when metadata is missing', async () => {
    writeRendererStorageCache(key, record.value);
    get.mockResolvedValue({ status, record });
    expect(await writeSharedStorageItemAsync(key, '[]')).toMatchObject({ ok: true });
    expect(save).toHaveBeenCalledWith({ key, value: '[]', expectedUpdatedAt: stamp });
  });
  it('F2 uses session cache for atomic OCC when metadata is missing', async () => {
    writeRendererStorageCache(key, record.value);
    get.mockImplementation(async (k: string) => ({ status, record: k === key ? record : null }));
    expect(await writeSharedStorageItemsAtomicallyAsync([{ key, value: '[]' }, { key: second, value: '[]' }])).toMatchObject({ ok: true });
    expect(batch).toHaveBeenCalledWith([{ key, value: '[]', expectedUpdatedAt: stamp }, { key: second, value: '[]', expectedUpdatedAt: null }]);
  });
  it('F2 preserves real conflict when cache differs from SQLite', async () => {
    writeRendererStorageCache(key, '[]');
    get.mockResolvedValue({ status, record });
    expect(await writeSharedStorageItemAsync(key, '[]')).toMatchObject({ ok: false });
    expect(save).not.toHaveBeenCalled();
  });
  it('F2 confirmed record updates session cache and removes durable business copy', () => {
    window.localStorage.setItem(key, '[]');
    applyConfirmedPersistedRecord(key, record.value, stamp);
    expect(readStorageItem(key)).toBe(record.value);
    expect(window.sessionStorage.getItem(key)).toBe(record.value);
    expect(window.localStorage.getItem(key)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(SQLITE_RECORD_METADATA_KEY)!)[key]).toBe(stamp);
  });
});
