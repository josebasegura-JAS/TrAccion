import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  environment: vi.fn(() => 'test'),
  start: vi.fn(),
  legacySave: vi.fn(),
  legacyStatus: vi.fn(),
}));
vi.mock('./persistence/traccionEnvironment.js', () => ({ getTraccionEnvironment: mocks.environment }));
vi.mock('./persistence/persistenceRuntime.js', () => ({ getPersistenceUserDataPath: () => '/tmp/traccion-test' }));
vi.mock('./sqlitePersistence.js', () => ({
  savePersistedRecordIfUnchanged: mocks.legacySave,
  getSqliteStatus: mocks.legacyStatus,
}));
vi.mock('./persistence/taskBatchPersistence.js', () => ({}));
vi.mock('./persistence/ticketRestauranteAtomicCalendarRemoval.js', () => ({}));
vi.mock('./persistence/ticketRestauranteAtomicPeopleImport.js', () => ({}));
vi.mock('./sqliteEngineWorkerClient.js', () => ({ startIsolatedTestEngine: mocks.start }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.clearAllMocks();
});

describe('Selección exclusiva del motor SQLite', () => {
  it('permite seleccionar el motor aislado en producción sin abrir el antiguo', async () => {
    mocks.environment.mockReturnValue('production');
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    const facade = await import('./sqlitePersistenceFacade.js');
    expect(facade.isIsolatedEngineEnabled()).toBe(true);
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('recupera solo tras salida en reposo y verifica la identidad sin repetir operaciones', async () => {
    mocks.environment.mockReturnValue('test');
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    const status = { ready: true, phase: 'active', databaseUuid: 'uuid', applicationId: 'traccion',
      environment: 'test', schemaVersion: 1, path: '/tmp/db/traccion.sqlite' };
    let exit!: (code: number) => void;
    const oldCall = vi.fn().mockResolvedValue(status);
    const recoveredCall = vi.fn().mockResolvedValue(status);
    mocks.start.mockImplementationOnce((_profile, onStatus, _connectivity, _environment, onBackups) => {
      onStatus(status);
      onBackups({ activeBackupOperations: 0, queuedBackupOperations: 0, pendingBackupRevisions: 0 });
      return { call: oldCall, exited: new Promise<number>(resolve => { exit = resolve; }),
        exitedWhileIdle: () => true, hasExited: () => true, getState: () => 'idle' };
    }).mockImplementationOnce(() => ({
      callExtra: recoveredCall, exited: new Promise<number>(() => undefined), getState: () => 'idle',
    }));
    const facade = await import('./sqlitePersistenceFacade.js');
    await facade.initializeSqlitePersistence();
    exit(1);
    await Promise.resolve();
    expect(facade.getSqliteStatus().ready).toBe(false);
    expect((await facade.checkSqliteHealth()).ok).toBe(true);
    expect(recoveredCall).toHaveBeenCalledWith('recoverAfterIdleExit', [status]);
    expect(oldCall).toHaveBeenCalledTimes(1);
    expect(mocks.start).toHaveBeenCalledTimes(2);
    expect(mocks.legacySave).not.toHaveBeenCalled();
  });

  it('mantiene el motor elegido y no recurre al antiguo ante un fallo remoto', async () => {
    mocks.environment.mockReturnValue('test');
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    const call = vi.fn().mockRejectedValue(new Error('timeout simulado'));
    mocks.start.mockReturnValue({
      call, exited: new Promise<number>(() => undefined),
      getState: () => 'uncertain',
    });
    const facade = await import('./sqlitePersistenceFacade.js');
    expect(facade.isIsolatedEngineEnabled()).toBe(true);
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '0');
    const record = { key: 'test', value: '{}', expectedUpdatedAt: null };
    await expect(facade.savePersistedRecordIfUnchanged(record)).rejects.toThrow('timeout simulado');
    expect(facade.getSqliteStatus().ready).toBe(false);
    await expect(facade.savePersistedRecordIfUnchanged(record)).rejects.toThrow('no disponible');
    expect((await facade.checkSqliteHealth()).ok).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.legacySave).not.toHaveBeenCalled();
    expect(mocks.legacyStatus).not.toHaveBeenCalled();
  });
  it('bloquea recuperación y reinicio con revisiones de backup pendientes, permite salir tras exit confirmado', async () => {
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    let exit!: (code: number) => void;
    let exited = false;
    const status = { ready: true, phase: 'active', databaseUuid: 'uuid', applicationId: 'traccion',
      environment: 'test', schemaVersion: 1, path: '/tmp/db/traccion.sqlite' };
    const call = vi.fn().mockResolvedValue(status);
    mocks.start.mockImplementationOnce((_profile, onStatus, _connectivity, _environment, onBackups) => {
      onStatus(status);
      onBackups({ activeBackupOperations: 0, queuedBackupOperations: 0, pendingBackupRevisions: 1 });
      return { call, exited: new Promise<number>(resolve => { exit = resolve; }),
        exitedWhileIdle: () => exited, hasExited: () => exited, getState: () => exited ? 'exited' : 'idle' };
    });
    const facade = await import('./sqlitePersistenceFacade.js');
    await facade.initializeSqlitePersistence();
    expect(facade.getSqliteRestartBackupSnapshot().pendingBackupRevisions).toBe(1);
    exited = true;
    exit(1);
    await Promise.resolve();
    expect((await facade.checkSqliteHealth()).ok).toBe(false);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(await facade.closeSqlitePersistence()).toMatchObject({ engineExitedUncleanly: true, engineExitSafeForRestart: false });
  });

  it('permite volver a solicitar cierre tras un fallo confirmado sin reactivar escritura', async () => {
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    const close = vi.fn().mockRejectedValueOnce(new Error('backup fallido')).mockResolvedValueOnce({ totalMs: 10 });
    mocks.start.mockReturnValueOnce({ call: vi.fn().mockResolvedValue({}), close,
      exited: new Promise<number>(() => undefined), hasExited: () => false, getState: () => 'idle' });
    const facade = await import('./sqlitePersistenceFacade.js');
    await facade.initializeSqlitePersistence();
    await expect(facade.closeSqlitePersistence()).rejects.toThrow('backup fallido');
    await expect(facade.savePersistedRecordIfUnchanged({ key: 'test', value: '{}', expectedUpdatedAt: null })).rejects.toThrow('no disponible');
    await expect(facade.closeSqlitePersistence()).resolves.toEqual({ totalMs: 10 });
    expect(close).toHaveBeenCalledTimes(2);
  });

  it.each(['databaseUuid', 'applicationId', 'environment', 'schemaVersion', 'path'] as const)(
    'rechaza recuperación con identidad discrepante: %s', async field => {
      mocks.environment.mockReturnValue('test');
      vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
      const status = { ready: true, phase: 'active', databaseUuid: 'uuid', applicationId: 'traccion',
        environment: 'test', schemaVersion: 1, path: '/tmp/db/traccion.sqlite' };
      let exit!: (code: number) => void;
      const recovered = { ...status, [field]: field === 'schemaVersion' ? 2 : 'different' };
      const callExtra = vi.fn().mockResolvedValue(recovered);
      mocks.start.mockImplementationOnce((_profile, onStatus, _connectivity, _environment, onBackups) => {
        onStatus(status);
        onBackups({ activeBackupOperations: 0, queuedBackupOperations: 0, pendingBackupRevisions: 0 });
        return { call: vi.fn().mockResolvedValue(status), exited: new Promise<number>(resolve => { exit = resolve; }),
          exitedWhileIdle: () => true, hasExited: () => true, getState: () => 'idle' };
      }).mockImplementationOnce(() => ({
        callExtra, exited: new Promise<number>(() => undefined), getState: () => 'idle',
      }));
      const facade = await import('./sqlitePersistenceFacade.js');
      await facade.initializeSqlitePersistence();
      exit(1);
      await Promise.resolve();
      expect((await facade.checkSqliteHealth()).ok).toBe(false);
      expect(facade.getSqliteStatus().ready).toBe(false);
      expect((await facade.checkSqliteHealth()).ok).toBe(false);
      expect(callExtra).toHaveBeenCalledTimes(1);
      expect(mocks.start).toHaveBeenCalledTimes(2);
      await expect(facade.savePersistedRecordIfUnchanged({ key: 'test', value: '{}', expectedUpdatedAt: null })).rejects.toThrow('no disponible');
      expect(mocks.legacySave).not.toHaveBeenCalled();
    },
  );

  it('bloquea recuperación si el último estado de backup es desconocido', async () => {
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    let exit!: (code: number) => void;
    const status = { ready: true, phase: 'active', databaseUuid: 'uuid', applicationId: 'traccion',
      environment: 'test', schemaVersion: 1, path: '/tmp/db/traccion.sqlite' };
    mocks.start.mockImplementationOnce((_profile, onStatus, _connectivity, _environment, onBackups) => {
      onStatus(status);
      onBackups(undefined);
      return { call: vi.fn().mockResolvedValue(status), exited: new Promise<number>(resolve => { exit = resolve; }),
        exitedWhileIdle: () => true, hasExited: () => true, getState: () => 'idle' };
    });
    const facade = await import('./sqlitePersistenceFacade.js');
    await facade.initializeSqlitePersistence();
    exit(1);
    await Promise.resolve();
    expect((await facade.checkSqliteHealth()).ok).toBe(false);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(facade.getSqliteStatus().ready).toBe(false);
  });

  it('requires fresh health verification after a late health reply and does not replay writes', async () => {
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    const status = { ready: true, phase: 'active', databaseUuid: 'uuid', applicationId: 'traccion', environment: 'test', schemaVersion: 1, path: '/tmp/db/traccion.sqlite' };
    let late!: (operation: string, response: { kind: string; id: number; value: unknown }) => void;
    let state = 'idle';
    const call = vi.fn().mockImplementationOnce(async () => { state = 'uncertain'; throw new Error('timeout'); })
      .mockResolvedValueOnce({ ok: true, status, checkedAt: '2026-11-30', message: 'OK' });
    mocks.start.mockImplementationOnce((_profile, onStatus, _connectivity, _environment, onBackups, onLate) => {
      onStatus(status);
      onBackups({ activeBackupOperations: 0, queuedBackupOperations: 0, pendingBackupRevisions: 0 });
      late = onLate;
      return { call, getState: () => state, exited: new Promise<number>(() => undefined), exitedWhileIdle: () => false };
    });
    const facade = await import('./sqlitePersistenceFacade.js');
    expect((await facade.checkSqliteHealth()).ok).toBe(false);
    expect(facade.getSqliteStatus().ready).toBe(false);
    state = 'idle';
    late('checkSqliteHealth', { kind: 'engine:result', id: 1, value: true });
    await expect(facade.savePersistedRecordIfUnchanged({ key: 'test', value: '{}', expectedUpdatedAt: null })).rejects.toThrow('no disponible');
    expect((await facade.checkSqliteHealth()).ok).toBe(true);
    expect(facade.getSqliteStatus().ready).toBe(true);
    expect(call.mock.calls).toEqual([['checkSqliteHealth'], ['checkSqliteHealth']]);
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });

  it('recovers the same owner after a confirmed shutdown backup failure, only after fresh health succeeds', async () => {
    vi.stubEnv('TRACCION_SQLITE_ENGINE_EXPERIMENT', '1');
    const status = { ready: true, phase: 'active', databaseUuid: 'uuid', applicationId: 'traccion', environment: 'test', schemaVersion: 1, path: '/tmp/db/traccion.sqlite' };
    const close = vi.fn().mockRejectedValueOnce(new Error('SHUTDOWN_BACKUP_FAILED: unable to open database file')).mockResolvedValueOnce({ totalMs: 10 });
    const call = vi.fn().mockResolvedValueOnce(status)
      .mockResolvedValueOnce({ ok: false, status: { ...status, ready: false }, checkedAt: '', message: 'offline' })
      .mockResolvedValueOnce({ ok: true, status, checkedAt: '', message: 'OK' });
    mocks.start.mockReturnValueOnce({ call, close, exited: new Promise<number>(() => undefined), hasExited: () => false, getState: () => 'idle' });
    const facade = await import('./sqlitePersistenceFacade.js');
    await facade.initializeSqlitePersistence();
    await expect(facade.closeSqlitePersistence()).rejects.toThrow('SHUTDOWN_BACKUP_FAILED');
    expect((await facade.checkSqliteHealth()).ok).toBe(false);
    await expect(facade.savePersistedRecordIfUnchanged({ key: 'test', value: '{}', expectedUpdatedAt: null })).rejects.toThrow('no disponible');
    expect((await facade.checkSqliteHealth()).ok).toBe(true);
    expect(facade.getSqliteStatus().ready).toBe(true);
    expect(await facade.closeSqlitePersistence()).toEqual({ totalMs: 10 });
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(call.mock.calls).toEqual([['initializeSqlitePersistence'], ['checkSqliteHealth'], ['checkSqliteHealth']]);
  });

});
