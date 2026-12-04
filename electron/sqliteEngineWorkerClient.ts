import { ingestMultiuserMetricSamples } from './multiuserPerformanceDiagnostics.js';
import { SQLITE_ENGINE_REQUEST_TIMEOUT_MS, isBackupSnapshot } from './sqliteEngineSafety.js';
import type { SafeRestartBackupSnapshot } from './safeRestartPolicy.js';
import { utilityProcess } from 'electron';
import type { TraccionEnvironment } from './persistence/traccionEnvironment.js';
import { fileURLToPath } from 'node:url';
import { createEngineClient, type SqliteEngineResponse } from './sqliteEngineTransport.js';
import type { DatabaseStatus, DatabaseConnectivityIssuePayload } from './sqlitePersistence.js';
import type * as Persistence from './sqlitePersistence.js';
import type { SqliteEngineOperationName } from './sqliteEngineOperations.js';

export function startIsolatedTestEngine(userData: string, onStatus?: (status: DatabaseStatus) => void, onConnectivity?: (payload: DatabaseConnectivityIssuePayload) => void, environment: TraccionEnvironment = 'test', onBackups?: (snapshot: SafeRestartBackupSnapshot | undefined) => void, onLateResponse?: (operation: string, response: SqliteEngineResponse) => void) {
  const child = utilityProcess.fork(fileURLToPath(new URL('./sqliteEngineWorker.js', import.meta.url)), [
    '--traccion-env=' + environment, '--sqlite-user-data=' + userData,
  ], { serviceName: 'TrAcción SQLite engine' });
  let exitConfirmed = false;
  let exitWasIdle = false;
  const exited = new Promise<number>((resolve) => child.once('exit', (code) => {
    exitWasIdle = client.getState() === 'idle';
    exitConfirmed = true;
    resolve(code);
  }));
  const client = createEngineClient({
    postMessage: (message) => child.postMessage(message),
    onMessage: (listener) => { child.on('message', listener); },
    onExit: (listener) => { child.on('exit', listener); },
  }, onLateResponse);
  let startupExpired = false;
  const onNotification = (message: unknown) => {
    if (startupExpired) return;
    if (!message || typeof message !== 'object' || !('kind' in message)) return;
    if (message.kind === 'engine:status' && 'status' in message) {
      onStatus?.(message.status as DatabaseStatus);
      const backups = 'backups' in message ? message.backups : undefined;
      onBackups?.(isBackupSnapshot(backups) ? backups : undefined);
    }
    if (message.kind === 'engine:backups') {
      const backups = 'backups' in message ? message.backups : undefined;
      onBackups?.(isBackupSnapshot(backups) ? backups : undefined);
    }
    if (message.kind === 'engine:metrics' && 'samples' in message) ingestMultiuserMetricSamples(message.samples);
    if (message.kind === 'engine:connectivity' && 'payload' in message) onConnectivity?.(message.payload as DatabaseConnectivityIssuePayload);
  };
  child.on('message', onNotification);
  const ready = new Promise<void>((resolve, reject) => {
    const onReady = (message: unknown) => {
      if (message && typeof message === 'object' && 'kind' in message && message.kind === 'engine:ready') {
        cleanup();
        resolve();
      }
    };
    const onEarlyExit = () => {
      cleanup();
      reject(new Error('El motor salió antes de confirmar su arranque.'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.removeListener('message', onReady);
      child.removeListener('exit', onEarlyExit);
    };
    const timer = setTimeout(() => {
      startupExpired = true;
      cleanup();
      child.removeListener('message', onNotification);
      // No se ha enviado ninguna petición SQLite antes de ready.
      // No considerar terminado el propietario hasta recibir exit.
      try { child.kill(); } catch (error) { console.warn('No se pudo terminar el motor sin ready.', error); }
      reject(new Error('El motor no confirmó su arranque.'));
    }, 15_000);
    child.on('message', onReady);
    child.once('exit', onEarlyExit);
  });
  // Sin recreación automática: el llamante debe conservar esta instancia
  // incluso cuando una petición expira.
  let closing = false;
  let closeMetrics: Persistence.ShutdownPerformanceMetrics | undefined;
  async function call<K extends SqliteEngineOperationName>(
    name: K, ...args: Parameters<(typeof Persistence)[K]>
  ): Promise<Awaited<ReturnType<(typeof Persistence)[K]>>> {
    if (closing || closeMetrics) throw new Error('Motor en cierre.');
    await ready;
    if (closing || closeMetrics) throw new Error('Motor en cierre.');
    return await client.call(name, args, SQLITE_ENGINE_REQUEST_TIMEOUT_MS) as Awaited<ReturnType<(typeof Persistence)[K]>>;
  }
  return {
    ready, call, exited,
    hasExited: () => exitConfirmed,
    exitedWhileIdle: () => exitConfirmed && exitWasIdle,
    async callExtra(name: string, args: unknown[]) {
      if (closing || closeMetrics) throw new Error('Motor en cierre.');
      await ready;
      if (closing || closeMetrics) throw new Error('Motor en cierre.');
      return client.call(name, args, SQLITE_ENGINE_REQUEST_TIMEOUT_MS);
    },
    getState: client.getState,
    async close() {
      if (closing) throw new Error('Cierre ya solicitado.');
      if (!closeMetrics && client.getState() !== 'idle') throw new Error('Motor ocupado o con resultado incierto.');
      closing = true;
      try {
        await ready;
        // Si ya confirmó cierre de la base, solo reiterar la orden de salida,
        // nunca repetir el backup ni la operación de cierre.
        closeMetrics ??= await client.call('closeSqlitePersistence', [], SQLITE_ENGINE_REQUEST_TIMEOUT_MS) as Persistence.ShutdownPerformanceMetrics;
        if (!exitConfirmed) child.postMessage('engine:shutdown');
        const code = await new Promise<number>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('El motor no confirmó su salida tras el cierre.')), 15_000);
          void exited.then((value) => { clearTimeout(timer); resolve(value); });
        });
        if (code !== 0) throw new Error('Salida SQLite no limpia: ' + code);
        return closeMetrics;
      } finally {
        closing = false;
      }
    },
  };
}
