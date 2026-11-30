import { getTraccionEnvironment } from '../persistence/traccionEnvironment.js';
import { resolveTestOutputDirectory } from '../persistence/testOutputPaths.js';
/**
 * Módulo Tareas, incluyendo selección/apertura de documentos vinculados y
 * mantenimiento automático del Excel compartido de tareas abiertas.
 */
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { IpcMainInvokeEvent, OpenDialogOptions } from 'electron';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { recordMultiuserMetric } from '../multiuserPerformanceDiagnostics.js';
import { enqueueSqliteIpc } from '../sqliteIpcQueue.js';
import {
  getSqliteStatus,
  loadTaskRecordsSnapshot,
  saveTaskRecordIfUnchanged,
  type SqliteTaskRecordsFilter,
} from '../sqlitePersistenceFacade.js';
import { saveTaskRecordsAtomically } from '../sqlitePersistenceFacade.js';
import {
  clearOpenTasksWordDirectory,
  getOpenTasksWordDirectory,
  setOpenTasksWordDirectory,
} from '../taskOpenWordPreferences.js';
import { exportOpenTasksWord, type TaskWordExportResult } from '../taskOpenWordExport.js';
import { createDebouncedSerialRefresh } from '../taskExcelRefreshScheduler.js';
import { createSerialTaskExcelQueue } from '../taskExcelExportQueue.js';
import {
  TASK_EXCEL_GENERATION_LOCK_DIRECTORY,
  TaskExcelLockBusyError,
  hasPublishedTaskExcelSignature,
  markPublishedTaskExcelSignature,
  taskExcelSnapshotSignature,
  withSharedTaskExcelLock,
} from '../taskExcelSharedPublication.js';

const allowedTaskDocumentExtensions = new Set([
  '.doc',
  '.docx',
  '.pdf',
  '.xls',
  '.xlsx',
  '.xlsm',
  '.msg',
  '.eml',
  '.txt',
  '.rtf',
  '.odt',
  '.ods',
  '.ppt',
  '.pptx',
]);

let lastOpenTasksExcelFailureMessage: string | null = null;

function assertAllowedTaskDocumentPath(filePath: string): void {
  if (!allowedTaskDocumentExtensions.has(path.extname(filePath).toLowerCase())) {
    throw new Error('Tipo de documento no permitido para abrir desde TrAcción.');
  }
}

async function selectTaskDocumentPaths(event: IpcMainInvokeEvent): Promise<string[] | null> {
  const browserWindow = BrowserWindow.fromWebContents(event.sender);
  const options: OpenDialogOptions = {
    title: 'Seleccionar documento para vincular a la tarea',
    properties: ['openFile', 'multiSelections'],
  };
  const result = browserWindow
    ? await dialog.showOpenDialog(browserWindow, options)
    : await dialog.showOpenDialog(options);

  return result.canceled ? null : result.filePaths;
}

async function openTaskDocumentPath(filePath: unknown): Promise<{ ok: boolean; message: string }> {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { ok: false, message: 'Ruta de documento no válida.' };
  }

  if (getTraccionEnvironment() === 'test') return { ok: false, message: 'La apertura de documentos vinculados está desactivada en PRUEBAS para proteger los originales.' };
  const normalizedPath = filePath.trim();

  try {
    assertAllowedTaskDocumentPath(normalizedPath);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Tipo de documento no permitido.',
    };
  }

  const openError = await shell.openPath(normalizedPath);
  if (openError) {
    return { ok: false, message: openError };
  }

  return { ok: true, message: 'Documento abierto.' };
}

// Las exportaciones manuales y automáticas comparten cola propia, sin
// retener la cola global SQLite durante la generación/transferencia del Excel.
const excelExportQueue = createSerialTaskExcelQueue();

function taskExcelDatedFileName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `Tareas_abiertas_${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}.xlsx`;
}

function refreshOpenTasksWord(automatic = false): Promise<TaskWordExportResult> {
  return excelExportQueue.enqueue(async () => {
    const startedAt = Date.now();
    if (automatic && getTraccionEnvironment() === 'test') {
      return { ok: true, skipped: true, path: null, count: 0, message: 'Excel automático desactivado en PRUEBAS.' };
    }
    const directoryPath = getTraccionEnvironment() === 'test'
      ? await resolveTestOutputDirectory(getSqliteStatus(), 'excel', 'tareas')
      : await enqueueSqliteIpc('tasks:get-open-word-directory', () => getOpenTasksWordDirectory());
    if (!directoryPath) {
      return { ok: true, skipped: true, path: null, count: 0,
        message: 'No hay carpeta configurada para el Excel de tareas abiertas.' };
    }
    await mkdir(directoryPath, { recursive: true });
    // Reservar la GENERACIÓN antes de leer las tareas. Solo un equipo prepara
    // el Excel a la vez. El lock existente de publicación sigue protegiendo
    // el rename atómico frente a clientes de versiones anteriores.
    try {
      return await withSharedTaskExcelLock(directoryPath, async () => {
        const readStartedAt = Date.now();
        const snapshot = await enqueueSqliteIpc('tasks:load-records', () =>
          loadTaskRecordsSnapshot({ mode: 'active' }),
        );
        recordMultiuserMetric('excel', 'snapshot-read', Date.now() - readStartedAt, !snapshot.status.ready);
        if (!snapshot.status.ready || snapshot.status.phase !== 'active') {
          return {
            ok: false, path: null, count: 0,
            message: snapshot.status.message ?? 'SQLite no está activa; no se ha actualizado el Excel.',
          };
        }

        const originalSignature = taskExcelSnapshotSignature(snapshot.records);
        if (automatic && await hasPublishedTaskExcelSignature(
          directoryPath, originalSignature, taskExcelDatedFileName(),
        )) {
          recordMultiuserMetric('excel', 'unchanged-skipped', Date.now() - startedAt);
          return {
            ok: true, skipped: true,
            path: path.join(directoryPath, taskExcelDatedFileName()),
            count: snapshot.records.length,
            message: 'Excel compartido ya actualizado por otro equipo; no se regenera.',
          };
        }

        const isSnapshotCurrent = async (): Promise<boolean> => {
          const latest = await enqueueSqliteIpc('tasks:load-records', () =>
            loadTaskRecordsSnapshot({ mode: 'active' }),
          );
          if (!latest.status.ready || latest.status.phase !== 'active') {
            throw new Error('SQLite no disponible para verificar la versión del Excel.');
          }
          return taskExcelSnapshotSignature(latest.records) === originalSignature;
        };

        const generationStartedAt = Date.now();
        const result = await exportOpenTasksWord(snapshot.records, directoryPath, isSnapshotCurrent);
        recordMultiuserMetric('excel', 'generate-and-publish', Date.now() - generationStartedAt, !result.ok);
        if (result.ok && !result.skipped && result.path) {
          // El Excel ya está publicado: si falla el marcador, solo provoca
          // una regeneración posterior, nunca una falsa confirmación.
          await markPublishedTaskExcelSignature(directoryPath, originalSignature, path.basename(result.path))
            .catch((error: unknown) => console.warn('[tareas-excel] Marcador de versión no actualizado.', error));
        }
        if (result.stale) scheduleOpenTasksWordRefresh();
        return result;
      }, { lockDirectoryName: TASK_EXCEL_GENERATION_LOCK_DIRECTORY, waitMs: automatic ? 0 : 12_000 });
    } catch (error) {
      if (automatic && error instanceof TaskExcelLockBusyError) {
        recordMultiuserMetric('excel', 'generation-owned-by-peer', Date.now() - startedAt);
        // El otro equipo puede publicar un snapshot anterior a este guardado.
        // Reintentar más adelante; el marcador evita duplicar trabajo.
        const retry = setTimeout(() => scheduleOpenTasksWordRefresh(), 30_000);
        retry.unref?.();
        return { ok: true, skipped: true, path: null, count: 0,
          message: 'Otro equipo está generando el Excel; comprobación aplazada.' };
      }
      recordMultiuserMetric('excel', 'generation-failed', Date.now() - startedAt, true);
      throw error;
    } finally {
      recordMultiuserMetric('excel', automatic ? 'automatic-total' : 'manual-total', Date.now() - startedAt);
    }
  });
}

function showOpenTasksExcelFailure(message: string): void {
  if (lastOpenTasksExcelFailureMessage === message) return;
  lastOpenTasksExcelFailureMessage = message;
  for (const browserWindow of BrowserWindow.getAllWindows()) {
    if (!browserWindow.isDestroyed()) {
      browserWindow.webContents.send('tasks:excel-backup-failed', message);
    }
  }
}

const automaticExcelRefresh = createDebouncedSerialRefresh(
  async () => {
    const result = await refreshOpenTasksWord(true);
    if (!result.ok) {
      console.warn(`[tareas-excel] ${result.message}`);
      showOpenTasksExcelFailure(result.message);
      return;
    }
    lastOpenTasksExcelFailureMessage = null;
  },
  (error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    const message = `No se ha podido actualizar el Excel de tareas abiertas: ${detail}`;
    console.warn(message, error);
    showOpenTasksExcelFailure(message);
  },
  45_000,
  2 * 60_000,
);

function scheduleOpenTasksWordRefresh(): void {
  if (getTraccionEnvironment() !== 'test') automaticExcelRefresh.schedule();
}

function isAtomicTaskBatchPayload(
  payload: unknown,
): payload is {
  records: Array<{ id: string; value: string; expectedUpdatedAt: string | null }>;
} {
  if (!payload || typeof payload !== 'object' || !('records' in payload)) return false;
  const records = (payload as { records?: unknown }).records;
  return Array.isArray(records) && records.every((record) => {
    if (!record || typeof record !== 'object') return false;
    const candidate = record as { id?: unknown; value?: unknown; expectedUpdatedAt?: unknown };
    return (
      typeof candidate.id === 'string' &&
      typeof candidate.value === 'string' &&
      (typeof candidate.expectedUpdatedAt === 'string' || candidate.expectedUpdatedAt === null)
    );
  });
}

export function registerTareasIpc(): void {
  ipcMain.handle('tasks:load-records', (_event, payload: unknown) => {
    const candidate = payload && typeof payload === 'object'
      ? payload as { mode?: unknown; id?: unknown; ids?: unknown }
      : null;
    const filter: SqliteTaskRecordsFilter = {};
    if (candidate && (candidate.mode === 'all' || candidate.mode === 'active' || candidate.mode === 'historical')) {
      filter.mode = candidate.mode;
    }
    if (candidate && candidate.ids !== undefined) {
      if (!Array.isArray(candidate.ids) || candidate.ids.length > 300 ||
        candidate.ids.some((id: unknown) => typeof id !== 'string' || !id.trim() || id.length > 256) ||
        candidate.id !== undefined) {
        throw new Error('Lista de identificadores de tareas inválida.');
      }
      filter.ids = [...new Set(candidate.ids as string[])];
    } else if (candidate && typeof candidate.id === 'string' && candidate.id.trim().length > 0 && candidate.id.length <= 256) {
      filter.id = candidate.id;
    }
    return enqueueSqliteIpc('tasks:load-records', () => loadTaskRecordsSnapshot(filter));
  });

  ipcMain.handle('tasks:save-record-if-unchanged', async (_event, payload: unknown) => {
    if (isAtomicTaskBatchPayload(payload)) {
      const result = await enqueueSqliteIpc('tasks:save-records-atomically', () =>
        saveTaskRecordsAtomically(payload.records),
      );
      if (result.ok && result.saved > 0) scheduleOpenTasksWordRefresh();
      return result;
    }

    if (!payload || typeof payload !== 'object') {
      return {
        ok: false,
        status: getSqliteStatus(),
        currentUpdatedAt: null,
        message: 'Payload de tarea inválido.',
      };
    }

    const candidate = payload as { id?: unknown; value?: unknown; expectedUpdatedAt?: unknown };
    if (
      typeof candidate.id !== 'string' ||
      typeof candidate.value !== 'string' ||
      (typeof candidate.expectedUpdatedAt !== 'string' && candidate.expectedUpdatedAt !== null)
    ) {
      return {
        ok: false,
        status: getSqliteStatus(),
        currentUpdatedAt: null,
        message: 'Payload de tarea inválido.',
      };
    }

    const result = await enqueueSqliteIpc('tasks:save-record-if-unchanged', () =>
      saveTaskRecordIfUnchanged({
        id: candidate.id as string,
        value: candidate.value as string,
        expectedUpdatedAt: candidate.expectedUpdatedAt as string | null,
      }),
    );

    if (result.ok) {
      scheduleOpenTasksWordRefresh();
    }

    return result;
  });

  ipcMain.handle('tasks:get-open-word-directory', () => getTraccionEnvironment() === 'test' ? null : enqueueSqliteIpc('tasks:get-open-word-directory', () => getOpenTasksWordDirectory()));

  ipcMain.handle('tasks:select-open-word-directory', async (event) => {
    if (getTraccionEnvironment() === 'test') {
      const result = await refreshOpenTasksWord();
      return { ok: result.ok, path: result.path ? path.dirname(result.path) : null, message: result.message };
    }
    const browserWindow = BrowserWindow.fromWebContents(event.sender);
    const options: OpenDialogOptions = {
      title: 'Seleccionar carpeta para el Excel automático de tareas abiertas',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = browserWindow
      ? await dialog.showOpenDialog(browserWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, path: await enqueueSqliteIpc('tasks:get-open-word-directory', () => getOpenTasksWordDirectory()), message: 'Selección cancelada.' };
    }

    const directoryPath = await enqueueSqliteIpc('tasks:set-open-word-directory', () => setOpenTasksWordDirectory(result.filePaths[0]));
    const exportResult = await refreshOpenTasksWord();
    return {
      ok: exportResult.ok,
      path: directoryPath,
      message: exportResult.message,
    };
  });

  ipcMain.handle('tasks:clear-open-word-directory', async () => {
    if (getTraccionEnvironment() !== 'test') await enqueueSqliteIpc('tasks:clear-open-word-directory', () => clearOpenTasksWordDirectory());
    return { ok: true, path: null, message: 'Carpeta del Excel de tareas eliminada.' };
  });

  ipcMain.handle('tasks:refresh-open-word', () => refreshOpenTasksWord());

  ipcMain.handle('tasks:select-document', (event) => selectTaskDocumentPaths(event));
  ipcMain.handle('tasks:open-document', (_event, filePath: unknown) =>
    openTaskDocumentPath(filePath),
  );
}
