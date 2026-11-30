import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSharedArrayRecord, saveNewSharedArrayRecord, saveSharedArrayMutation, deleteSharedArrayRecord } from './sharedRecordPersistence';
const m = vi.hoisted(() => ({ cache: vi.fn(), status: vi.fn(), busy: vi.fn(), clear: vi.fn(), feedback: vi.fn() }));
vi.mock('./persistence', () => ({ writeRendererStorageCache: m.cache }));
vi.mock('./databaseStatus', () => ({ publishDatabaseStatus: m.status }));
vi.mock('./persistenceFeedback', () => ({ publishPersistenceBusy: m.busy, clearPersistenceBusy: m.clear, emitPersistenceFeedback: m.feedback }));
type RecordValue = { id: string; updatedAt: string; text: string };
const key = 'traccion.v1.actividadesExternas.records';
const first: RecordValue = { id: 'a', updatedAt: 'v1', text: 'original' };
const other: RecordValue = { id: 'b', updatedAt: 'v2', text: 'remote' };
const next: RecordValue = { ...first, updatedAt: 'v3', text: 'edited' };
const status = { ready: true, phase: 'active', isDefaultPath: false };
const get = vi.fn(), load = vi.fn(), save = vi.fn();
const parseRecords = (value: string | null): RecordValue[] => value ? JSON.parse(value) as RecordValue[] : [];
const common = { storageKey: key, parseRecords, getRecordId: (r: RecordValue) => r.id };
const edit = { ...common, recordId: 'a', expectedUpdatedAt: 'v1', getRecordUpdatedAt: (r: RecordValue) => r.updatedAt, updateRecord: () => next };
const snapshot = { key, value: JSON.stringify([first, other]), updatedAt: 'collection-v2' };
beforeEach(() => {
  vi.resetAllMocks();
  get.mockResolvedValue({ status, record: snapshot });
  load.mockResolvedValue({ status, records: [snapshot] });
  save.mockResolvedValue({ ok: true, status, currentUpdatedAt: 'collection-v3' });
  vi.stubGlobal('traccion', { getPersistedRecord: get, loadPersistedRecords: load, saveLocalStorageRecordIfUnchanged: save });
});
afterEach(() => vi.unstubAllGlobals());
describe('T9: persistencia compartida de colecciones', () => {
  it('edita con token de colección y conserva cambios remotos de otros registros', async () => {
    expect(await saveSharedArrayRecord(edit)).toEqual({ records: [next, other], updatedRecord: next });
    expect(save).toHaveBeenCalledWith({ key, value: JSON.stringify([next, other]), expectedUpdatedAt: 'collection-v2' });
    expect(m.cache).toHaveBeenCalledWith(key, JSON.stringify([next, other]), 'sqlite');
    expect(load).not.toHaveBeenCalled();
  });
  it('rechaza versión individual obsoleta antes de escribir', async () => {
    await expect(saveSharedArrayRecord({ ...edit, expectedUpdatedAt: 'old' })).rejects.toThrow(/otro usuario/);
    expect(save).not.toHaveBeenCalled();
    expect(m.cache).not.toHaveBeenCalled();
  });
  it('no recrea un registro eliminado remotamente', async () => {
    get.mockResolvedValue({ status, record: { ...snapshot, value: JSON.stringify([other]) } });
    await expect(saveSharedArrayRecord(edit)).rejects.toThrow(/no existe/);
    expect(save).not.toHaveBeenCalled();
  });
  it('rechaza duplicados antes de escribir', async () => {
    await expect(saveNewSharedArrayRecord({ ...common, newRecord: first })).rejects.toThrow(/ya existe/);
    expect(save).not.toHaveBeenCalled();
  });
  it('crea colección ausente con token nulo', async () => {
    get.mockResolvedValue({ status, record: null });
    expect(await saveNewSharedArrayRecord({ ...common, newRecord: first })).toEqual({ records: [first], newRecord: first });
    expect(save).toHaveBeenCalledWith({ key, value: JSON.stringify([first]), expectedUpdatedAt: null });
  });
  it('usa lectura de snapshot completo cuando falta lectura individual', async () => {
    vi.stubGlobal('traccion', { loadPersistedRecords: load, saveLocalStorageRecordIfUnchanged: save });
    expect(await deleteSharedArrayRecord(edit)).toEqual({ records: [other] });
    expect(load).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ key, value: JSON.stringify([other]), expectedUpdatedAt: 'collection-v2' });
  });
  it('rechaza mutación si la base no está activa', async () => {
    get.mockResolvedValue({ status: { ready: false, phase: 'locked' }, record: snapshot });
    await expect(saveSharedArrayMutation({ ...common, updateRecords: () => [] })).rejects.toThrow(/SQLite/);
    expect(save).not.toHaveBeenCalled();
    expect(m.cache).not.toHaveBeenCalled();
  });
  it('no confirma caché si el token de colección entra en conflicto durante escritura', async () => {
    save.mockResolvedValue({ ok: false, status, message: 'conflicto' });
    await expect(saveSharedArrayRecord(edit)).rejects.toThrow('conflicto');
    expect(m.cache).not.toHaveBeenCalled();
    expect(m.feedback).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' }));
    expect(save).toHaveBeenCalledTimes(1);
  });
  it('no reintenta escritura de resultado indeterminado', async () => {
    save.mockRejectedValue(new Error('timeout'));
    await expect(saveSharedArrayMutation({ ...common, updateRecords: () => [next] })).rejects.toThrow('timeout');
    expect(save).toHaveBeenCalledTimes(1);
    expect(m.cache).not.toHaveBeenCalled();
  });
  it('bloquea escrituras si falta el IPC', async () => {
    vi.stubGlobal('traccion', undefined);
    await expect(saveSharedArrayRecord(edit)).rejects.toThrow(/SQLite compartido no disponible/);
    expect(m.cache).not.toHaveBeenCalled();
  });
});
