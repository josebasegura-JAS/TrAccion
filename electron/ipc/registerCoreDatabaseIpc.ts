/**
 * Ciclo de vida de la base de datos (estado, directorio, backups, vacuum, lock de sesión), auto-actualización de la app y bloqueos de registro (recordLock:*).
 * Extraído de main.ts como parte de la división de registerIpcHandlers()
 * en un fichero por área funcional.
 */
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import type { MessageBoxOptions, OpenDialogOptions } from 'electron';
import { enqueueSqliteIpc } from '../sqliteIpcQueue.js';
import { getTraccionEnvironment } from '../persistence/traccionEnvironment.js';
import { applyAppUpdate, checkForAppUpdate } from '../appUpdate.js';
import { userInfo } from 'node:os';
import {
  acquireRecordLock,
  changeSqliteDirectory,
  createLocalStorageBackup,
  createManualLocalBackup,
  getPersistedRecordSnapshot,
  getRecordLock,
  listOtherTaskLocks,
  getSqliteStatus,
  checkSqliteHealth,
  heartbeatRecordLock,
  listLocalBackups,
  loadPersistedRecordsSnapshot,
  loadPersistedRecordsHydrationSnapshot,
  getPersistedRecordsTokenSnapshot,
  migrateLocalStorageSnapshot,
  releaseRecordLock,
  resetSqliteDirectory,
  restoreLocalBackup,
  savePersistedRecord,
  savePersistedRecordIfUnchanged,
  savePersistedRecordsIfUnchanged,
  getSecondaryBackupDirectory,
  setSecondaryBackupDirectory,
  clearSecondaryBackupDirectory,
  getUpdatesDirectory,
  setUpdatesDirectory,
  clearUpdatesDirectory,
  getDailyLocalBackupSettings,
  setDailyLocalBackupEnabled,
  setDailyLocalBackupRetentionDays,
  setDailyLocalBackupDirectory,
  clearDailyLocalBackupDirectory,
  getVacuumStatus,
  vacuumDatabaseNow,
  runDataIntegrityAuditNow,
  getCurrentDatabaseLockInfo,
  forceReleaseDatabaseLock,
} from '../sqlitePersistenceFacade.js';

function normalizeRecordLockPayload(payload: unknown): { module: string; recordId: string } | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const candidate = payload as { module?: unknown; recordId?: unknown };
  if (typeof candidate.module !== 'string' || typeof candidate.recordId !== 'string') {
    return null;
  }

  const moduleName = candidate.module.trim();
  const recordId = candidate.recordId.trim();
  if (!moduleName || !recordId) {
    return null;
  }

  return { module: moduleName, recordId };
}

export function registerCoreDatabaseIpc(quitAfterUpdate: () => void = () => app.quit()): void {
  ipcMain.handle('app:get-windows-user', () => {
    try {
      return userInfo().username || 'Usuario local';
    } catch {
      return 'Usuario local';
    }
  });
  ipcMain.handle('app:environment', () => getTraccionEnvironment());
  ipcMain.handle('database:status', () => getSqliteStatus());
  // Serializar con lecturas y escrituras: no reabrir un handle mientras
  // una operación SQLite anterior continúa ejecutándose tras un timeout IPC.
  ipcMain.handle('database:health-check', () =>
    // Los reintentos del renderer comparten la misma comprobación, incluso
    // tras agotar su timeout de respuesta: no acumular trabajos en la cola.
    enqueueSqliteIpc('database:health-check', () => checkSqliteHealth(), true),
  );
  ipcMain.handle('database:select-directory', async (event) => {
    const browserWindow = BrowserWindow.fromWebContents(event.sender);
    const options: OpenDialogOptions = {
      title: 'Seleccionar carpeta para la base SQLite de TrAcción',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = browserWindow
      ? await dialog.showOpenDialog(browserWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled) {
      return getSqliteStatus();
    }

    const selectedDirectory = result.filePaths[0];
    if (!selectedDirectory) {
      return getSqliteStatus();
    }

    if (getTraccionEnvironment() === 'test') {
      const confirmation: MessageBoxOptions = {
        type: 'question', title: 'Vincular base de PRUEBAS',
        message: '¿Vincular la carpeta seleccionada al entorno de PRUEBAS?',
        detail: selectedDirectory + '\n\nSe validará la identidad de la base y se guardará la nueva vinculación solo si la conexión es correcta. No se copiará ni modificará la base de producción.',
        buttons: ['Cancelar', 'Vincular PRUEBAS'], defaultId: 0, cancelId: 0, noLink: true,
      };
      const decision = browserWindow
        ? await dialog.showMessageBox(browserWindow, confirmation)
        : await dialog.showMessageBox(confirmation);
      if (decision.response !== 1) return getSqliteStatus();
      return enqueueSqliteIpc('database:select-directory', () => changeSqliteDirectory(selectedDirectory, true));
    }
    return enqueueSqliteIpc('database:select-directory', () =>
      changeSqliteDirectory(selectedDirectory),
    );
  });
  ipcMain.handle('database:reset-directory', () =>
    enqueueSqliteIpc('database:reset-directory', () => resetSqliteDirectory()),
  );
  ipcMain.handle('database:get-secondary-backup-directory', () => enqueueSqliteIpc('database:get-secondary-backup-directory', () => getSecondaryBackupDirectory()));
  ipcMain.handle('database:set-secondary-backup-directory', async (event) => {
    const browserWindow = BrowserWindow.fromWebContents(event.sender);
    const options: OpenDialogOptions = {
      title: 'Seleccionar carpeta de respaldo secundario',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = browserWindow
      ? await dialog.showOpenDialog(browserWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, path: null };
    }

    await enqueueSqliteIpc('database:set-secondary-backup-directory', () => setSecondaryBackupDirectory(result.filePaths[0]));
    return { ok: true, path: result.filePaths[0] };
  });
  ipcMain.handle('database:clear-secondary-backup-directory', async () => {
    await enqueueSqliteIpc('database:clear-secondary-backup-directory', () => clearSecondaryBackupDirectory());
    return { ok: true };
  });
  ipcMain.handle('app-update:get-updates-directory', () => enqueueSqliteIpc('app-update:get-updates-directory', () => getUpdatesDirectory()));
  ipcMain.handle('app-update:set-updates-directory', async (event) => {
    const browserWindow = BrowserWindow.fromWebContents(event.sender);
    const options: OpenDialogOptions = {
      title: 'Seleccionar carpeta de actualizaciones de TrAcción',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = browserWindow
      ? await dialog.showOpenDialog(browserWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, path: null };
    }

    await enqueueSqliteIpc('app-update:set-updates-directory', () => setUpdatesDirectory(result.filePaths[0]));
    return { ok: true, path: result.filePaths[0] };
  });
  ipcMain.handle('app-update:clear-updates-directory', async () => {
    await enqueueSqliteIpc('app-update:clear-updates-directory', () => clearUpdatesDirectory());
    return { ok: true };
  });
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('app-update:check', async () => {
    const updatesDirectoryPath = await enqueueSqliteIpc('app-update:get-updates-directory', () => getUpdatesDirectory());
    return checkForAppUpdate(app.getVersion(), updatesDirectoryPath);
  });
  let updateRequestPending = false;
  ipcMain.handle('app-update:apply', async (event) => {
    if (getTraccionEnvironment() === 'test') return { ok: false, message: 'Actualización automática desactivada en PRUEBAS. Utiliza el EXE experimental.' };
    if (updateRequestPending) return { ok: false, message: 'Ya hay una actualización en preparación.' };
    updateRequestPending = true;
    let prepared = false;
    const freezeState: { window: BrowserWindow | null } = { window: null };
    try {
      // Verificar también el editor de la instancia que inicia la actualización.
      // No preparar un .cmd que pueda reemplazar el EXE si aquí hay cambios pendientes.
      const initiatingWindow = BrowserWindow.fromWebContents(event.sender);
      if (!initiatingWindow || initiatingWindow.isDestroyed()) {
        return { ok: false, message: 'No se ha podido identificar la ventana que solicita la actualización.' };
      }
      try {
        const approved: unknown = await initiatingWindow.webContents.executeJavaScript(
          'window.__traccionCanAutoRestart ? window.__traccionCanAutoRestart() === true : false',
          true,
        );
        if (approved !== true) {
          return { ok: false, message: 'Guarda o descarta los cambios sin guardar antes de actualizar.' };
        }
      } catch {
        return { ok: false, message: 'No se ha podido verificar el estado de edición. La actualización no continuará.' };
      }
      const updatesDirectoryPath = await enqueueSqliteIpc('app-update:get-updates-directory', () => getUpdatesDirectory());
      const result = await applyAppUpdate(app.getVersion(), updatesDirectoryPath, async () => {
        if (initiatingWindow.isDestroyed() || initiatingWindow.webContents.isDestroyed()) return false;
        try {
          initiatingWindow.setEnabled(false);
          freezeState.window = initiatingWindow;
          return (await initiatingWindow.webContents.executeJavaScript(
            'window.__traccionCanAutoRestart ? window.__traccionCanAutoRestart() === true : false', true,
          )) === true;
        } catch { return false; }
      });
      prepared = result.ok;
      if (result.ok) {
        // app.quit() dispara el cierre ordenado habitual (copia de seguridad
        // de SQLite incluida vía el listener de before-quit ya existente); el
        // .bat lanzado por applyAppUpdate espera a que este proceso muera de
        // verdad antes de sustituir el .exe y relanzar.
        setImmediate(quitAfterUpdate);
      }
      return result;
    } finally {
      if (!prepared) {
        updateRequestPending = false;
        const frozenWindow = freezeState.window;
        if (frozenWindow && !frozenWindow.isDestroyed()) frozenWindow.setEnabled(true);
      }
    }
  });
  ipcMain.handle('database:get-daily-local-backup-settings', () => enqueueSqliteIpc('database:get-daily-local-backup-settings', () => getDailyLocalBackupSettings()));
  ipcMain.handle('database:set-daily-local-backup-enabled', async (_event, payload: unknown) => {
    const candidate = payload as { enabled?: unknown } | null;
    const enabled = typeof candidate?.enabled === 'boolean' ? candidate.enabled : true;
    await enqueueSqliteIpc('database:set-daily-local-backup-enabled', () => setDailyLocalBackupEnabled(enabled));
    return enqueueSqliteIpc('database:get-daily-local-backup-settings', () => getDailyLocalBackupSettings());
  });
  ipcMain.handle(
    'database:set-daily-local-backup-retention-days',
    async (_event, payload: unknown) => {
      const candidate = payload as { retentionDays?: unknown } | null;
      const retentionDays =
        typeof candidate?.retentionDays === 'number' ? candidate.retentionDays : 7;
      await enqueueSqliteIpc('database:set-daily-local-backup-retention-days', () => setDailyLocalBackupRetentionDays(retentionDays));
      return enqueueSqliteIpc('database:get-daily-local-backup-settings', () => getDailyLocalBackupSettings());
    },
  );
  ipcMain.handle('database:set-daily-local-backup-directory', async (event) => {
    const browserWindow = BrowserWindow.fromWebContents(event.sender);
    const options: OpenDialogOptions = {
      title: 'Seleccionar carpeta para la copia diaria local',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = browserWindow
      ? await dialog.showOpenDialog(browserWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, settings: await enqueueSqliteIpc('database:get-daily-local-backup-settings', () => getDailyLocalBackupSettings()) };
    }

    await enqueueSqliteIpc('database:set-daily-local-backup-directory', () => setDailyLocalBackupDirectory(result.filePaths[0]));
    return { ok: true, settings: await enqueueSqliteIpc('database:get-daily-local-backup-settings', () => getDailyLocalBackupSettings()) };
  });
  ipcMain.handle('database:clear-daily-local-backup-directory', async () => {
    await enqueueSqliteIpc('database:clear-daily-local-backup-directory', () => clearDailyLocalBackupDirectory());
    return enqueueSqliteIpc('database:get-daily-local-backup-settings', () => getDailyLocalBackupSettings());
  });
  ipcMain.handle('database:list-local-backups', () =>
    enqueueSqliteIpc('database:list-local-backups', () => listLocalBackups()),
  );
  ipcMain.handle('database:create-manual-backup', () =>
    enqueueSqliteIpc('database:create-manual-backup', async () => {
      await createManualLocalBackup();
      return { ok: true };
    }),
  );
  ipcMain.handle('database:get-vacuum-status', () =>
    enqueueSqliteIpc('database:get-vacuum-status', () => getVacuumStatus()),
  );
  ipcMain.handle('database:vacuum-now', () =>
    enqueueSqliteIpc('database:vacuum-now', () => vacuumDatabaseNow()),
  );
  ipcMain.handle('database:run-integrity-audit', () =>
    enqueueSqliteIpc('database:run-integrity-audit', () => runDataIntegrityAuditNow()),
  );
  ipcMain.handle('database:get-current-lock', () =>
    enqueueSqliteIpc('database:get-current-lock', () => getCurrentDatabaseLockInfo()),
  );
  ipcMain.handle('database:force-release-lock', () =>
    enqueueSqliteIpc('database:force-release-lock', () => forceReleaseDatabaseLock()),
  );
  ipcMain.handle('database:restore-local-backup', (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') {
      return enqueueSqliteIpc('database:restore-local-backup', () => restoreLocalBackup(''));
    }

    const candidate = payload as { id?: unknown };
    return enqueueSqliteIpc('database:restore-local-backup', () =>
      restoreLocalBackup(typeof candidate.id === 'string' ? candidate.id : ''),
    );
  });
  ipcMain.handle('database:load-persisted-records', () =>
    enqueueSqliteIpc('database:load-persisted-records', () => loadPersistedRecordsSnapshot()),
  );
  ipcMain.handle('database:load-persisted-records-hydration', () =>
    enqueueSqliteIpc('database:load-persisted-records-hydration', () =>
      loadPersistedRecordsHydrationSnapshot(),
    ),
  );
  ipcMain.handle('database:get-persisted-record', (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') {
      return { status: getSqliteStatus(), record: null };
    }

    const candidate = payload as { key?: unknown };
    if (typeof candidate.key !== 'string' || !candidate.key.trim()) {
      return { status: getSqliteStatus(), record: null };
    }

    const key = candidate.key;
    return enqueueSqliteIpc('database:get-persisted-record', () => getPersistedRecordSnapshot(key));
  });
  ipcMain.handle('database:get-persisted-records-token', () =>
    enqueueSqliteIpc('database:get-persisted-records-token', () =>
      getPersistedRecordsTokenSnapshot(),
    ),
  );
  ipcMain.handle('database:backup-local-storage', (_event, payload: unknown) => {
    if (
      !payload ||
      typeof payload !== 'object' ||
      !Array.isArray((payload as { records?: unknown }).records)
    ) {
      return getSqliteStatus();
    }

    return enqueueSqliteIpc('database:backup-local-storage', () =>
      createLocalStorageBackup(payload as { records: { key: string; value: string }[] }),
    );
  });
  ipcMain.handle('database:migrate-local-storage', (_event, payload: unknown) => {
    if (
      !payload ||
      typeof payload !== 'object' ||
      !Array.isArray((payload as { records?: unknown }).records)
    ) {
      return getSqliteStatus();
    }

    return enqueueSqliteIpc('database:migrate-local-storage', () =>
      migrateLocalStorageSnapshot(payload as { records: { key: string; value: string }[] }),
    );
  });
  ipcMain.handle('database:save-local-storage-record', (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') {
      return getSqliteStatus();
    }

    const candidate = payload as { key?: unknown; value?: unknown };
    if (typeof candidate.key !== 'string' || typeof candidate.value !== 'string') {
      return getSqliteStatus();
    }

    const key = candidate.key;
    const value = candidate.value;
    return enqueueSqliteIpc('database:save-local-storage-record', () =>
      savePersistedRecord({ key, value }),
    );
  });
  ipcMain.handle('database:save-local-storage-record-if-unchanged', (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') {
      return {
        ok: false,
        status: getSqliteStatus(),
        currentUpdatedAt: null,
        message: 'Payload de guardado inválido.',
      };
    }

    const candidate = payload as { key?: unknown; value?: unknown; expectedUpdatedAt?: unknown };
    if (
      typeof candidate.key !== 'string' ||
      typeof candidate.value !== 'string' ||
      (typeof candidate.expectedUpdatedAt !== 'string' && candidate.expectedUpdatedAt !== null)
    ) {
      return {
        ok: false,
        status: getSqliteStatus(),
        currentUpdatedAt: null,
        message: 'Payload de guardado inválido.',
      };
    }

    const key = candidate.key;
    const value = candidate.value;
    const expectedUpdatedAt = candidate.expectedUpdatedAt;
    return enqueueSqliteIpc('database:save-local-storage-record-if-unchanged', () =>
      savePersistedRecordIfUnchanged({
        key,
        value,
        expectedUpdatedAt,
      }),
    );
  });
  ipcMain.handle('database:save-local-storage-records-if-unchanged', (_event, payload: unknown) => {
    const candidate = payload as { records?: unknown } | null;
    if (!candidate || !Array.isArray(candidate.records)) {
      return {
        ok: false,
        status: getSqliteStatus(),
        currentUpdatedAt: null,
        message: 'Payload de guardado atómico inválido.',
      };
    }

    const records = candidate.records;
    const valid = records.every((item) => {
      if (!item || typeof item !== 'object') return false;
      const record = item as { key?: unknown; value?: unknown; expectedUpdatedAt?: unknown };
      return (
        typeof record.key === 'string' &&
        Boolean(record.key.trim()) &&
        typeof record.value === 'string' &&
        (typeof record.expectedUpdatedAt === 'string' || record.expectedUpdatedAt === null)
      );
    });

    if (!valid) {
      return {
        ok: false,
        status: getSqliteStatus(),
        currentUpdatedAt: null,
        message: 'Payload de guardado atómico inválido.',
      };
    }

    return enqueueSqliteIpc('database:save-local-storage-records-if-unchanged', () =>
      savePersistedRecordsIfUnchanged(
        records as Array<{ key: string; value: string; expectedUpdatedAt: string | null }>,
      ),
    );
  });
  ipcMain.handle('recordLock:acquire', (_event, payload: unknown) => {
    const normalized = normalizeRecordLockPayload(payload);
    return normalized
      ? enqueueSqliteIpc('recordLock:acquire', () => acquireRecordLock(normalized))
      : { ok: false, status: 'error', lock: null, message: 'Identificador de bloqueo inválido.' };
  });
  ipcMain.handle('recordLock:heartbeat', (_event, payload: unknown) => {
    const normalized = normalizeRecordLockPayload(payload);
    // Los heartbeats son idempotentes y el TTL de 30s tolera alguno perdido;
    // se ejecutan fuera de la cola para no bloquear escrituras de datos.
    return normalized
      ? heartbeatRecordLock(normalized)
      : { ok: false, status: 'error', lock: null, message: 'Identificador de bloqueo inválido.' };
  });
  ipcMain.handle('recordLock:release', (_event, payload: unknown) => {
    const normalized = normalizeRecordLockPayload(payload);
    return normalized
      ? enqueueSqliteIpc('recordLock:release', () => releaseRecordLock(normalized))
      : { ok: false, status: 'error', lock: null, message: 'Identificador de bloqueo inválido.' };
  });
  ipcMain.handle('recordLock:list-other-tasks', () => enqueueSqliteIpc('recordLock:list-other-tasks', () => listOtherTaskLocks(), true));
  ipcMain.handle('recordLock:get', (_event, payload: unknown) => {
    const normalized = normalizeRecordLockPayload(payload);
    return normalized
      ? enqueueSqliteIpc('recordLock:get', () => getRecordLock(normalized))
      : { ok: false, status: 'error', lock: null, message: 'Identificador de bloqueo inválido.' };
  });
}
