import { getSqliteIncidentReport } from './sqliteIncidentJournal.js';
import { notifyMainWatchdogOperation, registerMainWatchdogOperationSender } from './mainWatchdogBridge.js';
import { startSqliteWorkerProbeSupervisor } from './sqliteWorkerProbeSupervisor.js';
import { startLocalInstanceUpdateListener } from './localUpdateInstances.js';
import { beginSqliteRestartDrain, cancelSqliteRestartDrain, getSqliteIpcQueueDiagnostics } from './sqliteIpcQueue.js';
import { assessSafeRestart, isAutomaticRestartCooldownOver } from './safeRestartPolicy.js';
import { getMultiuserPerformanceReport } from './multiuserPerformanceDiagnostics.js';
import { app, BrowserWindow, dialog, ipcMain, Menu, utilityProcess } from 'electron';
import type { IpcMainEvent, MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isAllowedAppNavigation } from './navigationPolicy.js';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isDev = !app.isPackaged;

const isIsolatedTestEnvironment = process.argv.includes('--traccion-env=test');
const isMultiuserTestClientB = process.argv.includes('--traccion-test-user-b');
const showInterfaceDuringSqliteStartup = isIsolatedTestEnvironment || process.env.TRACCION_SQLITE_ENGINE_EXPERIMENT === '1';


const devServerUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';
const appIconPath = path.join(__dirname, '../build/icon/traccion-icon-256.ico');
const splashHtmlPath = path.join(__dirname, '../build/icon/splash.html');
const shutdownHtmlPath = path.join(__dirname, '../build/icon/shutdown.html');
const splashMinimumVisibleMs = 2_000;
const splashMaximumVisibleMs = 60_000;
const shutdownPerformanceFileName = 'last-shutdown-performance.json';
const startupBeganAt = Date.now();
const startupTimeline: Array<{ label: string; elapsedMs: number }> = [];
const startupKind = 'normal';
function startupMark(label: string): void {
  startupTimeline.push({ label, elapsedMs: Date.now() - startupBeganAt });
}
function startupReport() {
  return { kind: startupKind, ...(showInterfaceDuringSqliteStartup ? { environment: isIsolatedTestEnvironment ? 'test' : 'production', engine: 'isolated', pid: process.pid } : {}), measuredFrom: 'inicio del proceso principal Electron', recordedAt: new Date(startupBeganAt).toISOString(), steps: [...startupTimeline] };
}
function saveStartupReport(): void {
  void writeFile(path.join(app.getPath('userData'), 'last-startup-performance.json'), JSON.stringify(startupReport()), 'utf8')
    .catch((error: unknown) => console.warn('[startup] No se pudo guardar diagnóstico.', error));
}

interface PersistedShutdownPerformance {
  recordedAt: string;
  totalMs: number;
  vacuumMs: number;
  shutdownBackupMs: number;
  closeDatabaseMs: number;
  shutdownBackupPrepareMs?: number;
  shutdownBackupJsonMs?: number;
  shutdownBackupLocalSqliteMs?: number;
  shutdownBackupSharedSqliteMs?: number;
  shutdownBackupDailySqliteMs?: number;
  shutdownBackupWarnings?: ('daily' | 'secondary')[];
}

function shutdownPerformancePath(): string {
  return path.join(app.getPath('userData'), shutdownPerformanceFileName);
}

async function writeShutdownPerformance(metrics: Omit<PersistedShutdownPerformance, 'recordedAt'>): Promise<void> {
  const payload: PersistedShutdownPerformance = { recordedAt: new Date().toISOString(), ...metrics };
  await writeFile(shutdownPerformancePath(), JSON.stringify(payload), 'utf8');
}

async function readShutdownPerformance(): Promise<PersistedShutdownPerformance | null> {
  try {
    const raw = await readFile(shutdownPerformancePath(), 'utf8');
    return JSON.parse(raw) as PersistedShutdownPerformance;
  } catch {
    return null;
  }
}

type SqlitePersistenceModule = typeof import('./sqlitePersistenceFacade.js');
type ConnectivityIssueNotifier = Parameters<SqlitePersistenceModule['setDatabaseConnectivityIssueNotifier']>[0];
let sqlitePersistenceModulePromise: Promise<SqlitePersistenceModule> | null = null;
let isQuitAfterSqlitePersistenceClosed = false;
let isShutdownInProgress = false;
let isRendererCloseApproved = false;
let isCloseConfirmationInProgress = false;
let shutdownWindow: BrowserWindow | null = null;
let startupSplashWindow: BrowserWindow | null = null;
let startupInProgress = false;
let startupCloseRequested = false;
const startupWarningMs = 30_000;

function loadSqlitePersistenceModule(): Promise<SqlitePersistenceModule> {
  sqlitePersistenceModulePromise ??= import('./sqlitePersistenceFacade.js');
  return sqlitePersistenceModulePromise;
}

async function rendererAllowsAppClose(mainWindow: BrowserWindow): Promise<boolean> {
  if (mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed() || mainWindow.webContents.isCrashed()) return true;
  try {
    const approved: unknown = await mainWindow.webContents.executeJavaScript(
      'window.__traccionConfirmAppClose ? window.__traccionConfirmAppClose() : null',
      true,
    );
    if (approved === null) {
      const answer = await dialog.showMessageBox(mainWindow, { type: 'warning', title: 'Cerrar TrAcción', message: 'No se puede comprobar si hay cambios sin guardar. ¿Desea cerrar de todos modos?', buttons: ['Cancelar', 'Cerrar'], defaultId: 0, cancelId: 0 });
      return answer.response === 1;
    }
    return approved === true;
  } catch (error) {
    console.warn('No se ha podido consultar el estado de cambios sin guardar antes del cierre.', error);
    return false;
  }
}

async function requestRendererAppClose(mainWindow: BrowserWindow): Promise<void> {
  if (isCloseConfirmationInProgress || isShutdownInProgress || isQuitAfterSqlitePersistenceClosed) return;
  isCloseConfirmationInProgress = true;
  try {
    const approved = await rendererAllowsAppClose(mainWindow);
    if (!approved) return;
    isRendererCloseApproved = true;
    app.quit();
  } finally {
    isCloseConfirmationInProgress = false;
  }
}

// Los reinicios manuales y automáticos comparten exactamente las mismas
// comprobaciones de seguridad y el procedimiento normal de cierre.
let restartRequestInProgress = false;
let restartAfterConfirmedClose = false;
const autoRestartGuardPath = () => path.join(app.getPath('userData'), 'sqlite-auto-restart-guard.json');

async function getLastAutomaticRestartAt(): Promise<number | null> {
  try {
    const raw = await readFile(autoRestartGuardPath(), 'utf8');
    const value: unknown = JSON.parse(raw);
    const timestamp = value && typeof value === 'object' && 'at' in value
      ? (value as { at: unknown }).at : null;
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
      throw new Error('La marca local de reinicio automático es inválida.');
    }
    return timestamp;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error &&
        (error as { code?: unknown }).code === 'ENOENT') return null;
    // Ante lectura dudosa, no habilitar otro reinicio automático.
    throw error;
  }
}

async function rendererAllowsSafeRestart(mainWindow: BrowserWindow, automatic: boolean): Promise<boolean> {
  if (mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return false;
  try {
    const expression = automatic
      ? 'window.__traccionCanAutoRestart ? window.__traccionCanAutoRestart() === true : false'
      : 'window.__traccionConfirmAppClose ? window.__traccionConfirmAppClose() : false';
    return (await mainWindow.webContents.executeJavaScript(expression, true)) === true;
  } catch {
    return false; // No poder consultar el editor nunca autoriza un reinicio.
  }
}

ipcMain.handle('database:ipc-queue-diagnostics', () => getSqliteIpcQueueDiagnostics());
// Resumen agregado sin contenidos ni identificadores personales.
ipcMain.handle('performance:multiuser-report', () => getMultiuserPerformanceReport());
ipcMain.handle('database:incident-report', () => getSqliteIncidentReport());
ipcMain.handle('app:main-watchdog-report', () => {
  const file = path.join(app.getPath('userData'), 'electron-main-watchdog.jsonl');
  try {
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-40).flatMap((line) => {
      try {
        const event: unknown = JSON.parse(line);
        if (event && typeof event === 'object' && 'phase' in event && 'at' in event) return [event];
      } catch { /* ignorar líneas parciales tras un cuelgue */ }
      return [];
    });
  } catch { return []; }
});

ipcMain.handle('app:request-safe-restart', async (event, payload?: { automatic?: unknown }) => {
  if (restartRequestInProgress || restartAfterConfirmedClose || isShutdownInProgress) {
    return { ok: false, message: 'Ya se está preparando el cierre de TrAcción.' };
  }
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || window.isDestroyed()) return { ok: false, message: 'La ventana ya no está disponible.' };
  const automatic = payload?.automatic === true;
  restartRequestInProgress = true;
  let drainAcquired = false;
  let restarting = false;
  try {
    const persistence = await loadSqlitePersistenceModule();
    const restartSafety = () => assessSafeRestart(
      getSqliteIpcQueueDiagnostics(),
      persistence.getSqliteRestartBackupSnapshot(),
      getSqliteIncidentReport().uncertain.length,
    );
    let safety = restartSafety();
    if (!safety.ok) return safety;

    if (automatic) {
      const sqliteStatus = persistence.getSqliteStatus();
      if (sqliteStatus.isDefaultPath || (sqliteStatus.ready && sqliteStatus.phase === 'active')) {
        return { ok: false, message: 'No se ha confirmado una incidencia SQLite activa que justifique reinicio automático.' };
      }
      let previousAt: number | null;
      try {
        previousAt = await getLastAutomaticRestartAt();
      } catch {
        return { ok: false, message: 'No se puede comprobar el límite de reinicios automáticos; se mantiene la sesión.' };
      }
      if (!isAutomaticRestartCooldownOver(previousAt, Date.now())) {
        return { ok: false, message: 'Reinicio automático omitido para evitar un bucle de reinicios durante 30 minutos.' };
      }
    }

    const approved = await rendererAllowsSafeRestart(window, automatic);
    if (!approved) {
      return { ok: false, message: automatic
        ? 'Reinicio automático cancelado: hay cambios sin guardar o la interfaz no permite comprobarlos.'
        : 'Reinicio cancelado: conserva los cambios pendientes o vuelve a intentarlo.' };
    }
    // Comprobar de nuevo tras la espera asíncrona del renderer: durante un
    // diálogo podrían haber empezado escrituras o backups. Entrar en drain
    // hace que las nuevas peticiones IPC SQLite sean rechazadas, no encoladas.
    safety = restartSafety();
    if (!safety.ok) return safety;
    if (!beginSqliteRestartDrain()) {
      return { ok: false, message: 'Ha empezado otra operación SQLite antes del cierre; reinicio cancelado.' };
    }
    drainAcquired = true;
    safety = restartSafety();
    if (!safety.ok) return safety;

    if (automatic) {
      // Marca local ANTES de relanzar. Si el cierre falla, no repetiremos el
      // intento automáticamente en un bucle de arranque.
      try {
        await writeFile(autoRestartGuardPath(), JSON.stringify({ at: Date.now() }), 'utf8');
      } catch {
        return { ok: false, message: 'No se pudo registrar el reinicio automático; se conserva la sesión.' };
      }
      // El chequeo silencioso no abre diálogos y debe seguir siendo válido.
      if (!(await rendererAllowsSafeRestart(window, true))) {
        return { ok: false, message: 'Han aparecido cambios sin guardar; reinicio automático cancelado.' };
      }
      safety = restartSafety();
      if (!safety.ok) return safety;
    }

    // Conservar explícitamente --traccion-env=test tras un reinicio supervisado.
    // Perderlo arrancaría el ejecutable como producción por defecto.
    restartAfterConfirmedClose = true;
    restarting = true;
    isRendererCloseApproved = true;
    setImmediate(() => app.quit()); // ejecutar cierre ordenado y backup existente
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'No se pudo preparar el reinicio supervisado.' };
  } finally {
    if (drainAcquired && !restarting) cancelSqliteRestartDrain();
    restartRequestInProgress = false;
  }
});

function logStartupPhase(startedAt: number, phase: string): void { console.info(`[startup] ${phase}: ${Date.now() - startedAt} ms`); }
function createContextMenu(mainWindow: BrowserWindow): void {
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const template: MenuItemConstructorOptions[] = [];

    if (params.isEditable && params.misspelledWord) {
      const suggestions = params.dictionarySuggestions.slice(0, 6);
      if (suggestions.length > 0) {
        for (const suggestion of suggestions) {
          template.push({
            label: suggestion,
            click: () => mainWindow.webContents.replaceMisspelling(suggestion),
          });
        }
      } else {
        template.push({ label: 'Sin sugerencias ortográficas', enabled: false });
      }
      template.push({
        label: 'Añadir al diccionario',
        click: () => mainWindow.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      });
      template.push({ type: 'separator' });
    }

    if (params.isEditable) {
      template.push(
        { role: 'undo', label: 'Deshacer', enabled: params.editFlags.canUndo },
        { role: 'redo', label: 'Rehacer', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', label: 'Cortar', enabled: params.editFlags.canCut },
        { role: 'copy', label: 'Copiar', enabled: params.editFlags.canCopy },
        { role: 'paste', label: 'Pegar', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', label: 'Seleccionar todo', enabled: params.editFlags.canSelectAll },
      );
    } else {
      template.push(
        { role: 'copy', label: 'Copiar', enabled: params.selectionText.length > 0 },
        { type: 'separator' },
        { role: 'selectAll', label: 'Seleccionar todo' },
      );
    }

    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });
}
type SplashStepStatus = 'pending' | 'active' | 'done' | 'error';

function createSplashWindow(): BrowserWindow {
  const splashWindow = new BrowserWindow({ width: 500, height: 540, resizable: false, movable: true, minimizable: false, maximizable: false, closable: true, frame: false, show: false, alwaysOnTop: true, skipTaskbar: true, title: 'Cargando TrAcción', backgroundColor: '#0F1F2A', icon: appIconPath, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  startupSplashWindow = splashWindow;
  splashWindow.once('closed', () => { if (startupSplashWindow === splashWindow) startupSplashWindow = null; });
  splashWindow.on('close', (event) => {
    if (!startupInProgress || startupSplashWindow !== splashWindow) return;
    event.preventDefault();
    requestStartupClose();
  });
  splashWindow.center();
  splashWindow.once('ready-to-show', () => {
    if (!splashWindow.isDestroyed()) splashWindow.show();
  });
  splashWindow.loadFile(splashHtmlPath).catch(() => undefined);
  return splashWindow;
}

// No cerrar ni volver a inicializar SQLite mientras una activación anterior
// pueda seguir ejecutando E/S. El cierre solicitado se realiza al asentarse.
function requestStartupClose(): void {
  if (startupCloseRequested) return;
  startupCloseRequested = true;
  startupMark('Cierre solicitado durante arranque');
  saveStartupReport();
  const splash = startupSplashWindow;
  if (splash && !splash.isDestroyed()) {
    void splash.webContents.executeJavaScript('window.__traccionSplashShowClosing?.()', true)
      .catch(() => undefined);
  }
}

function updateSplashStep(
  splashWindow: BrowserWindow | null,
  step: string,
  status: SplashStepStatus,
  detail?: string,
): void {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  const payload = JSON.stringify({ step, status, detail });
  void splashWindow.webContents
    .executeJavaScript(`window.__traccionSplashUpdate?.(${payload})`, true)
    .catch(() => undefined);
}
function createShutdownWindow(): BrowserWindow {
  const shutdownWindow = new BrowserWindow({ width: 460, height: 360, resizable: false, movable: true, minimizable: false, maximizable: false, closable: false, frame: false, show: true, alwaysOnTop: true, skipTaskbar: true, title: 'Cerrando TrAcción', backgroundColor: '#0F1F2A', icon: appIconPath, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  shutdownWindow.center();
  shutdownWindow.loadFile(shutdownHtmlPath).catch(() => undefined);
  return shutdownWindow;
}
function waitForSplashPaint(splashWindow: BrowserWindow, timeoutMs = 700): Promise<void> {
  if (splashWindow.isDestroyed()) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => { if (settled) return; settled = true; setTimeout(resolve, 60); };
    const timeout = setTimeout(finish, timeoutMs);
    splashWindow.webContents.once('did-finish-load', () => { clearTimeout(timeout); finish(); });
    splashWindow.webContents.once('did-fail-load', () => { clearTimeout(timeout); finish(); });
  });
}
function closeSplashAndShowMain(splashWindow: BrowserWindow | null, mainWindow: BrowserWindow, rendererReady: boolean): void {
  if (mainWindow.isDestroyed() || startupCloseRequested) return;
  // La ventana principal sigue oculta mientras Chromium y React construyen su primera imagen.
  mainWindow.show();
  mainWindow.focus();
  startupMark(rendererReady ? 'Dashboard visible' : 'Dashboard visible en modo diagnóstico');
  saveStartupReport();
  if (splashWindow && !splashWindow.isDestroyed()) {
    // La transición interna no es una solicitud de cierre del usuario.
    // SQLite puede seguir inicializándose en paralelo en el entorno test.
    if (startupSplashWindow === splashWindow) startupSplashWindow = null;
    splashWindow.close();
  }
}
function showMainAfterSplash(splashWindow: BrowserWindow | null, mainWindow: BrowserWindow, splashStartedAt: number, rendererReady = false): void {
  const remainingMs = Math.max(0, splashMinimumVisibleMs - (Date.now() - splashStartedAt));
  setTimeout(() => closeSplashAndShowMain(splashWindow, mainWindow, rendererReady), remainingMs);
}
function createWindow(splashWindow: BrowserWindow | null = null, splashStartedAt = Date.now(), setConnectivityIssueNotifier?: (notifier: ConnectivityIssueNotifier) => void): BrowserWindow {
  const mainWindowTitle = `Cuadro de Mando RRLL - TrAcción V.${app.getVersion()}${isIsolatedTestEnvironment ? ' · PRUEBAS · BASE AISLADA' : ''}${isMultiuserTestClientB ? ' · CLIENTE B' : ''}${process.env.TRACCION_SQLITE_ENGINE_EXPERIMENT === '1' ? ' · SQLite: MOTOR AISLADO' : ''}`;
  const mainWindow = new BrowserWindow({ width: 1360, height: 860, minWidth: 1180, minHeight: 720, title: mainWindowTitle, backgroundColor: '#0F1F2A', icon: appIconPath, show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  // El <title> del renderer no debe sustituir el título corporativo/versionado de la ventana.
  mainWindow.webContents.on('page-title-updated', (event) => {
    event.preventDefault();
    if (!mainWindow.isDestroyed()) mainWindow.setTitle(mainWindowTitle);
  });
  // Mantener cerradas las ventanas emergentes y la navegación a otros documentos.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Las descargas de Chromium no pueden elegir una ruta de producción en PRUEBAS.
  // Los exportadores compatibles usan el IPC asíncrono de archivos de pruebas.
  const blockTestDownload = (event: Electron.Event, _item: Electron.DownloadItem, contents: Electron.WebContents) => {
    if (contents !== mainWindow.webContents) return;
    event.preventDefault();
    dialog.showErrorBox('TrAcción · PRUEBAS', 'Esta descarga directa no está habilitada en PRUEBAS. Usa una exportación gestionada por TrAcción. No se ha guardado ningún archivo.');
  };
  const downloadSession = isIsolatedTestEnvironment ? mainWindow.webContents.session : undefined;
  downloadSession?.on('will-download', blockTestDownload);
  const trustedMainDocument = isDev
    ? devServerUrl
    : pathToFileURL(path.join(__dirname, '../dist/index.html')).href;
  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isAllowedAppNavigation(navigationUrl, trustedMainDocument)) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.on('will-prevent-unload', (event) => {
    if (isRendererCloseApproved && isQuitAfterSqlitePersistenceClosed) event.preventDefault();
  });
  mainWindow.on('close', (event) => {
    if (isRendererCloseApproved || isShutdownInProgress || isQuitAfterSqlitePersistenceClosed) return;
    event.preventDefault();
    void requestRendererAppClose(mainWindow);
  });
  createContextMenu(mainWindow);
  setConnectivityIssueNotifier?.((payload) => { if (!mainWindow.isDestroyed()) mainWindow.webContents.send('database:connectivity-issue', payload); });
  let hasRequestedMainWindowShow = false;
  const requestMainWindowShow = (markInterfaceReady = true): void => {
    if (hasRequestedMainWindowShow || mainWindow.isDestroyed()) return;
    hasRequestedMainWindowShow = true;
    clearTimeout(forceShowTimer);
    if (markInterfaceReady) updateSplashStep(splashWindow, 'interface', 'done');
    startupMark(markInterfaceReady ? 'Transición: render completado' : 'Transición: espera agotada');
    showMainAfterSplash(splashWindow, mainWindow, splashStartedAt, markInterfaceReady);
  };
  const forceShowTimer: ReturnType<typeof setTimeout> = setTimeout(() => {
    updateSplashStep(splashWindow, 'interface', 'error', 'La interfaz no confirmó el arranque en 60 segundos. Se abrirá para permitir el diagnóstico.');
    requestMainWindowShow(false);
  }, splashMaximumVisibleMs);
  const onBootVisible = (event: IpcMainEvent): void => { if (event.sender === mainWindow.webContents) requestMainWindowShow(!showInterfaceDuringSqliteStartup); };
  // Solo la primera señal pertenece al arranque. Una recarga tardía del
  // renderer no debe añadir un segundo «React preparado» con minutos u horas.
  let hasRecordedRendererReady = false;
  const onRendererReady = (event: IpcMainEvent): void => {
    if (event.sender !== mainWindow.webContents || hasRecordedRendererReady) return;
    hasRecordedRendererReady = true;
    startupMark('React preparado');
    saveStartupReport();
    requestMainWindowShow();
  };
  const reportRendererFailure = (detail: string): void => {
    startupMark('Fallo renderer: ' + detail.slice(0, 600));
    saveStartupReport();
  };
  if (isIsolatedTestEnvironment) {
    mainWindow.webContents.on('console-message', (_event, level, message) => {
      if (level === 3) reportRendererFailure(message);
    });
  }
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
      requestMainWindowShow(false);
      reportRendererFailure('Proceso renderer finalizado: ' + details.reason);
      dialog.showErrorBox('TrAcción · Error de interfaz', 'El proceso de interfaz ha terminado: ' + details.reason + '. Consulta last-startup-performance.json.');
    });
  const handleMainLoadFailure = (error: unknown): void => {
    reportRendererFailure(error instanceof Error ? error.message : String(error));
    clearTimeout(forceShowTimer);
    dialog.showErrorBox('TrAcción · Error de carga', 'No se pudo cargar la interfaz. Consulta last-startup-performance.json.');
    showMainAfterSplash(splashWindow, mainWindow, splashStartedAt);
  };
  const rendererLoadStartedAt = Date.now();
  mainWindow.webContents.once('did-finish-load', () => {
    startupMark(`HTML del renderer cargado (${Date.now() - rendererLoadStartedAt} ms)`);
    updateSplashStep(splashWindow, 'interface', 'active', 'Interfaz cargada. Esperando a que termine su inicialización…');
    // El HTML estático se puede mostrar aunque el bundle JS no llegue a ejecutarse.
    if (showInterfaceDuringSqliteStartup) requestMainWindowShow(false);
  });
  ipcMain.on('app:boot-visible', onBootVisible);
  ipcMain.on('app:renderer-ready', onRendererReady);
  mainWindow.once('closed', () => { downloadSession?.removeListener('will-download', blockTestDownload); clearTimeout(forceShowTimer); ipcMain.removeListener('app:boot-visible', onBootVisible); ipcMain.removeListener('app:renderer-ready', onRendererReady); setConnectivityIssueNotifier?.(null); });
  if (isDev) mainWindow.loadURL(devServerUrl).catch(handleMainLoadFailure);
  else mainWindow.loadFile(path.join(__dirname, '../dist/index.html')).catch(handleMainLoadFailure);
  return mainWindow;
}

async function registerIpcHandlers(): Promise<void> {
  ipcMain.handle('performance:last-shutdown', () => readShutdownPerformance());
  ipcMain.handle('performance:startup-report', () => startupReport());
  const [
    { registerCoreDatabaseIpc }, { registerSorteosIpc }, { registerPlantillaIpc }, { registerTareasIpc }, { registerSesionesIpc }, { registerVinculogramaIpc }, { registerCriteriosRrllIpc }, { registerTicketRestauranteIpc }, { registerPresupuestosIpc }, { registerEspecialesIpc }, { registerTeletrabajoIpc }, { registerConfiguracionIpc }, { registerLicenciasSinSueldoIpc }, { registerSharedDocumentIpc }, { registerLoteriaIpc }, { registerOperationalExcelBackupIpc }, { registerAyudaEscolarIpc },
  ] = await Promise.all([
    import('./ipc/registerCoreDatabaseIpc.js'), import('./ipc/registerSorteosIpc.js'), import('./ipc/registerPlantillaIpc.js'), import('./ipc/registerTareasIpc.js'), import('./ipc/registerSesionesIpc.js'), import('./ipc/registerVinculogramaIpc.js'), import('./ipc/registerCriteriosRrllIpc.js'), import('./ipc/registerTicketRestauranteIpc.js'), import('./ipc/registerPresupuestosIpc.js'), import('./ipc/registerEspecialesIpc.js'), import('./ipc/registerTeletrabajoIpc.js'), import('./ipc/registerConfiguracionIpc.js'), import('./ipc/registerLicenciasSinSueldoIpc.js'), import('./ipc/registerSharedDocumentIpc.js'), import('./ipc/registerLoteriaIpc.js'), import('./ipc/registerOperationalExcelBackupIpc.js'), import('./ipc/registerAyudaEscolarIpc.js'),
  ]);
  registerCoreDatabaseIpc(() => { isRendererCloseApproved = true; app.quit(); }); registerSorteosIpc(); registerPlantillaIpc(); registerTareasIpc(); registerSesionesIpc(); registerVinculogramaIpc(); registerCriteriosRrllIpc(); registerTicketRestauranteIpc(); registerPresupuestosIpc(); registerEspecialesIpc(); registerTeletrabajoIpc(); registerConfiguracionIpc(); registerLicenciasSinSueldoIpc(); registerSharedDocumentIpc(); registerLoteriaIpc(); registerOperationalExcelBackupIpc(); registerAyudaEscolarIpc();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  app.whenReady().then(async () => {
    const startupStartedAt = Date.now();
    startupMark('Electron preparado');
    app.setAppUserModelId('com.metro.rrll.traccion');
    // Cada proceso portable anuncia su presencia únicamente en este PC.
    // Al actualizar, las otras instancias podrán solicitar su propio cierre
    // ordenado (formularios y cierre SQLite) sin matar procesos.
    try {
      let frozenPeerWindow: BrowserWindow | null = null;
      const unregisterLocalPeer = await startLocalInstanceUpdateListener(
        async () => {
          const window = BrowserWindow.getAllWindows().find((candidate) => candidate !== startupSplashWindow && candidate !== shutdownWindow && !candidate.isDestroyed());
          if (!window || window.webContents.isDestroyed()) return false;
          try { return (await window.webContents.executeJavaScript('window.__traccionCanAutoRestart ? window.__traccionCanAutoRestart() === true : false', true)) === true; } catch { return false; }
        },
        () => {
          isRendererCloseApproved = true;
          app.quit();
        },
        async () => {
          const window = BrowserWindow.getAllWindows().find((candidate) => candidate !== startupSplashWindow && candidate !== shutdownWindow && !candidate.isDestroyed());
          if (!window || window.webContents.isDestroyed()) return false;
          try {
            window.setEnabled(false);
            frozenPeerWindow = window;
            return (await window.webContents.executeJavaScript('window.__traccionCanAutoRestart ? window.__traccionCanAutoRestart() === true : false', true)) === true;
          } catch { return false; }
        },
        () => {
          if (frozenPeerWindow && !frozenPeerWindow.isDestroyed()) frozenPeerWindow.setEnabled(true);
          frozenPeerWindow = null;
        },
      );
      app.on('will-quit', unregisterLocalPeer);
    } catch (error) {
      console.warn('[actualizador] No se ha podido registrar la coordinación entre instancias locales.', error);
    }
    // Diagnóstico ligero y LOCAL, no escribe ni consulta la carpeta SMB.
    // Cada equipo genera su propio fichero para comparar dos usuarios.
    let multiuserReportWriting = false;
    const multiuserReportPath = path.join(app.getPath('userData'), 'last-multiuser-performance.json');
    const persistMultiuserReport = async (): Promise<void> => {
      if (multiuserReportWriting) return;
      multiuserReportWriting = true;
      try {
        await writeFile(multiuserReportPath, JSON.stringify(getMultiuserPerformanceReport(), null, 2), 'utf8');
      } catch (error) {
        console.warn('[multiuser-perf] No se pudo guardar diagnóstico local.', error);
      } finally {
        multiuserReportWriting = false;
      }
    };
    const multiuserReportTimer = setInterval(() => { void persistMultiuserReport(); }, 60_000);
    multiuserReportTimer.unref?.();
    app.on('will-quit', () => { clearInterval(multiuserReportTimer); void persistMultiuserReport(); });
    // Los eventos de navegador solo indican transición de interfaz de red.
    // No afirman que SMB haya recuperado conectividad.
    let watchdogNetworkSender: ((phase: 'online' | 'offline' | 'connection-change') => void) | null = null;
    ipcMain.on('app:network-transition-diagnostic', (_event, phase: unknown) => {
      if (phase === 'online' || phase === 'offline' || phase === 'connection-change') {
        try { watchdogNetworkSender?.(phase); } catch { /* diagnóstico opcional */ }
      }
    });
    // El watchdog reside fuera del event loop principal; solo escribe diagnósticos locales.
    try {
      const watchdog = utilityProcess.fork(path.join(__dirname, 'mainWatchdogWorker.js'), [], {
        serviceName: 'TrAcción main watchdog',
      });
      registerMainWatchdogOperationSender((message) => watchdog.postMessage(message));
      watchdogNetworkSender = (phase) => watchdog.postMessage({ kind: 'network', phase, at: Date.now() });
      const sendHeartbeat = () => watchdog.postMessage({ kind: 'heartbeat', at: Date.now(), file: app.getPath('userData') });
      sendHeartbeat();
      const heartbeatTimer = setInterval(sendHeartbeat, 2_000);
      watchdog.on('exit', () => { clearInterval(heartbeatTimer); registerMainWatchdogOperationSender(null); watchdogNetworkSender = null; });
      app.on('will-quit', () => {
        clearInterval(heartbeatTimer);
        registerMainWatchdogOperationSender(null);
        watchdogNetworkSender = null;
        try { watchdog.postMessage({ kind: 'shutdown', at: Date.now() }); } catch { /* ya cerrado */ }
      });
    } catch (error) {
      console.warn('[main-watchdog] No se pudo iniciar el supervisor independiente.', error);
    }
    // PR9C: prueba del aislamiento, desactivada en producción por defecto.
    // Este proceso solo prueba SQLite en memoria; no participa en los bloqueos SMB.
    // Activación explícita: TRACCION_SQLITE_WORKER_PROBE=1
    if (process.env.TRACCION_SQLITE_WORKER_PROBE === '1') {
      try {
        const probe = startSqliteWorkerProbeSupervisor({
          createChild: () => {
            const child = utilityProcess.fork(path.join(__dirname, 'sqliteWorkerProbe.js'), [], {
              serviceName: 'TrAcción SQLite isolation probe',
            });
            return {
              postMessage: (message) => child.postMessage(message),
              kill: () => { child.kill(); return true; },
              onMessage: (handler) => { child.on('message', (message: unknown) => handler(message)); },
              onExit: (handler) => { child.on('exit', handler); },
            };
          },
          onState: (probeState) => {
            console.info(`[sqlite-worker-probe] estado=${probeState}`);
          },
        });
        app.on('will-quit', () => probe.stop());
      } catch (error) {
        console.warn('[sqlite-worker-probe] No se pudo iniciar el proceso auxiliar de prueba.', error);
      }
    }
    Menu.setApplicationMenu(null);
    const splashStartedAt = Date.now();
    startupInProgress = true;
    const splashWindow = createSplashWindow();
    const startupWarning = setTimeout(() => {
      startupMark('Arranque pendiente tras 30 segundos');
      saveStartupReport();
      if (!splashWindow.isDestroyed() && !startupCloseRequested) {
        void splashWindow.webContents.executeJavaScript('window.__traccionSplashShowSlow?.()', true)
          .catch(() => undefined);
      }
    }, startupWarningMs);
    await waitForSplashPaint(splashWindow);
    startupMark('Splash principal preparado');
    updateSplashStep(splashWindow, 'electron', 'done');
    updateSplashStep(splashWindow, 'persistence', 'active');
    logStartupPhase(startupStartedAt, 'splash visible');

    try {
      if (startupCloseRequested) return;
      notifyMainWatchdogOperation('start', 'startup:load-persistence');
      const persistence = await loadSqlitePersistenceModule().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        updateSplashStep(splashWindow, 'persistence', 'error', message || 'No se pudo cargar el motor de datos.');
        throw error;
      });
      notifyMainWatchdogOperation('finish', 'startup:load-persistence');
      if (startupCloseRequested) return;
      updateSplashStep(splashWindow, 'persistence', 'done');
      startupMark('Motor SQLite importado');
      logStartupPhase(startupStartedAt, 'persistence module loaded');

      updateSplashStep(splashWindow, 'database', 'active');
      updateSplashStep(splashWindow, 'services', 'active');
      // Un bloqueo de la base compartida NO debe impedir crear el dashboard.
      // Los servicios IPC sí son necesarios para que Ajustes y el monitor
      // puedan indicar el estado de la base y reintentar la conexión.
      notifyMainWatchdogOperation('start', 'startup:initialize-sqlite');
      const databaseInitialization = persistence.initializeSqlitePersistence().then((dbStatus) => {
          startupMark('Estado inicial SQLite obtenido');
          updateSplashStep(
            splashWindow, 'database', dbStatus.ready ? 'done' : 'error',
            dbStatus.ready ? undefined : dbStatus.message ?? 'La base compartida no está disponible; edición bloqueada.',
          );
        }).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          updateSplashStep(splashWindow, 'database', 'error', message || 'No se pudo inicializar la base de datos.');
          throw error;
        }).finally(() => notifyMainWatchdogOperation('finish', 'startup:initialize-sqlite'));
      const ipcRegistration = registerIpcHandlers().then(() => {
          startupMark('Servicios IPC registrados');
          updateSplashStep(splashWindow, 'services', 'done');
        }).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          updateSplashStep(splashWindow, 'services', 'error', message || 'No se pudieron preparar los servicios internos.');
          startupMark('Fallo al registrar servicios IPC');
          saveStartupReport();
          throw error;
        });
      // Observar inmediatamente el rechazo, incluso si el renderer se abre antes.
      const databaseOutcome = databaseInitialization.catch((error: unknown) => {
        console.error('[startup] SQLite no pudo inicializarse; edición bloqueada.', error);
        startupMark('Fallo de inicialización SQLite');
        saveStartupReport();
      });
      if (showInterfaceDuringSqliteStartup) {
        await ipcRegistration;
      } else {
        await Promise.all([databaseOutcome, ipcRegistration]);
      }
      logStartupPhase(startupStartedAt, showInterfaceDuringSqliteStartup ? 'IPC ready; SQLite initialization pending or complete' : 'SQLite and IPC ready');

      if (startupCloseRequested) return;
      updateSplashStep(splashWindow, 'interface', 'active');
      startupMark('Creación de ventana principal');
      createWindow(splashWindow, splashStartedAt, persistence.setDatabaseConnectivityIssueNotifier);
      logStartupPhase(startupStartedAt, 'main window loading');
      // El motor aislado permite mostrar el HTML sin esperar al SMB. No
      // finalizar el arranque ni admitir cierre hasta terminar la activación.
      if (showInterfaceDuringSqliteStartup) await databaseOutcome;
      saveStartupReport();
      app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(null, Date.now(), persistence.setDatabaseConnectivityIssueNotifier); });
    } catch (error: unknown) {
      console.error('[startup] Error durante el arranque de TrAcción.', error);
      // Error irrecuperable en servicios IPC: hacer visible el fallo y ofrecer
      // cierre, en lugar de mantener indefinidamente la pantalla al 80 %.
      updateSplashStep(splashWindow, 'interface', 'error',
        error instanceof Error ? error.message : 'No se ha podido preparar la interfaz.');
      if (!splashWindow.isDestroyed()) {
        void splashWindow.webContents.executeJavaScript('window.__traccionSplashShowFatal?.()', true)
          .catch(() => undefined);
      }
    } finally {
      clearTimeout(startupWarning);
      notifyMainWatchdogOperation('finish', 'startup:load-persistence');
      notifyMainWatchdogOperation('finish', 'startup:initialize-sqlite');
      startupInProgress = false;
      if (startupCloseRequested) {
        isRendererCloseApproved = true;
        startupMark('Inicialización finalizada; cierre solicitado');
        saveStartupReport();
        app.quit();
      }
    }
  });
  app.on('before-quit', (event) => {
    if (isQuitAfterSqlitePersistenceClosed) return;
    if (startupInProgress) {
      event.preventDefault();
      requestStartupClose();
      return;
    }
    if (!isRendererCloseApproved && !isShutdownInProgress) {
      const mainWindow = BrowserWindow.getAllWindows().find((candidate) => candidate !== startupSplashWindow && candidate !== shutdownWindow && !candidate.isDestroyed());
      if (mainWindow) {
        event.preventDefault();
        void requestRendererAppClose(mainWindow);
        return;
      }
    }
    event.preventDefault();
    if (isShutdownInProgress) return;
    isShutdownInProgress = true;
    shutdownWindow = createShutdownWindow();
    const shutdownStartedAt = Date.now();
    // Persistimos una marca al comenzar el cierre. Así el siguiente arranque puede
    // diagnosticar también un cierre que no llegue a completar la escritura final.
    void writeShutdownPerformance({ totalMs: 0, vacuumMs: 0, shutdownBackupMs: 0, closeDatabaseMs: 0 })
      .catch((error: unknown) => console.warn('No se ha podido iniciar la métrica de cierre.', error));
    const finishQuit = (): void => {
      isQuitAfterSqlitePersistenceClosed = true;
      if (shutdownWindow && !shutdownWindow.isDestroyed()) shutdownWindow.destroy();
      shutdownWindow = null;
      if (restartAfterConfirmedClose) {
        restartAfterConfirmedClose = false;
        app.relaunch({ args: process.argv.slice(1) });
      }
      app.quit();
    };
    void loadSqlitePersistenceModule()
      .then(({ closeSqlitePersistence }) => closeSqlitePersistence())
      .then(async (metrics) => {
        if (metrics.engineExitedUncleanly) {
          if (!metrics.engineExitSafeForRestart) {
            restartAfterConfirmedClose = false;
            cancelSqliteRestartDrain();
          }
          dialog.showErrorBox('TrAcción · Motor SQLite finalizado',
            'El proceso SQLite ya ha terminado. Se permite salir, pero no se confirma un cierre limpio ni una copia de cierre. Revisa el diario de incidencias antes de repetir operaciones.');
        }
        if (metrics.shutdownHandleCloseFailure) {
          restartAfterConfirmedClose = false;
          cancelSqliteRestartDrain();
          await writeFile(path.join(app.getPath('userData'), 'last-sqlite-shutdown-error.json'), JSON.stringify({ recordedAt: new Date().toISOString(), reason: metrics.shutdownHandleCloseFailure, ownerExited: true }), 'utf8').catch((error: unknown) => console.warn('No se pudo registrar el cierre del handle.', error));
        }
        if (metrics.shutdownBackupFailure) {
          restartAfterConfirmedClose = false;
          cancelSqliteRestartDrain();
          await writeFile(path.join(app.getPath('userData'), 'last-incomplete-shutdown-backup.json'),
            JSON.stringify({ recordedAt: new Date().toISOString(), reason: metrics.shutdownBackupFailure }), 'utf8')
            .catch((error: unknown) => console.warn('No se pudo registrar el backup pendiente.', error));
          console.warn('SQLite cerrado; copia de seguridad pendiente:', metrics.shutdownBackupFailure);
        }
        if (metrics.shutdownBackupWarnings?.length) {
          // El motor confirmó cierre. No relanzar automáticamente mientras
          // falten destinos de backup. Conservar un informe independiente
          // que no desaparece al sobrescribir la métrica del siguiente cierre.
          restartAfterConfirmedClose = false;
          cancelSqliteRestartDrain();
          const destinations = metrics.shutdownBackupWarnings.map(item => item === 'daily' ? 'diaria' : 'secundaria').join(', ');
          await writeFile(path.join(app.getPath('userData'), 'last-incomplete-shutdown-backup.json'),
            JSON.stringify({ recordedAt: new Date().toISOString(), incompleteDestinations: metrics.shutdownBackupWarnings }), 'utf8')
            .catch((error: unknown) => console.warn('No se pudo registrar el backup incompleto.', error));
          console.warn('Copias adicionales pendientes:', destinations);
        }
        await writeShutdownPerformance({ ...metrics, totalMs: Math.max(metrics.totalMs, Date.now() - shutdownStartedAt) })
          .catch((error: unknown) => console.warn('No se pudo guardar la métrica de cierre.', error));
        finishQuit();
      })
      .catch((error: unknown) => {
        console.warn('No se ha podido completar el cierre SQLite antes de salir.', error);
        const reason = error instanceof Error ? error.message : String(error);
        void writeFile(path.join(app.getPath('userData'), 'last-sqlite-shutdown-error.json'), JSON.stringify({ recordedAt: new Date().toISOString(), reason, queue: getSqliteIpcQueueDiagnostics() }), 'utf8').catch(() => undefined);
        restartAfterConfirmedClose = false;
        cancelSqliteRestartDrain();
        if (process.env.TRACCION_SQLITE_ENGINE_EXPERIMENT !== '1') {
          finishQuit();
          return;
        }
        if (shutdownWindow && !shutdownWindow.isDestroyed()) shutdownWindow.destroy();
        shutdownWindow = null;
        isShutdownInProgress = false;
        isRendererCloseApproved = false;
        dialog.showErrorBox('TrAcción · Cierre SQLite no confirmado',
          'No se ha confirmado el cierre del motor. Se conserva la sesión bloqueada para evitar interrumpir una operación incierta. No repitas guardados ni fuerces el cierre sin revisar el diagnóstico. Motivo: ' + reason);
      });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
