import { stat } from 'node:fs/promises';
import path from 'node:path';
import { getTraccionEnvironment } from './persistence/traccionEnvironment.js';
import { getSqliteIpcQueueDiagnostics, runCurrentSqliteIpcAsWrite } from './sqliteIpcQueue.js';
import {
  createVolatileOwnerId,
  resolveStableOwnerId,
} from './persistence/stableOwnerIdentity.js';
import type { Database } from 'better-sqlite3';
import {
  createSimpleJsonModuleRepository,
} from './persistence/simpleJsonModuleRepository.js';
import { pruneLocalStorageBackups } from './persistence/maintenanceQueries.js';
import {
  CURRENT_SCHEMA_VERSION,
  readCurrentSchemaVersion,
} from './persistence/schemaMigrations.js';
import {
  findForeignTaskEditingLock,
  type RecordLockOwnerInfo as RecordLockModuleOwnerInfo,
  type RecordLockPayload as RecordLockModulePayload,
  type RecordLockResult as RecordLockModuleResult,
} from './persistence/recordLocks.js';
import {
  createRecordLockService,
  type RecordLockService,
} from './persistence/recordLockService.js';
import {
  getConfiguredDatabaseDirectory,
  getDatabasePathForDirectory,
  getDefaultDatabaseDirectory,
  readDatabasePreferences,
  writeDatabasePreferences,
} from './persistence/databasePreferences.js';
import { createEmployeeRepository } from './persistence/employeeRepository.js';
import { createSorteosRepository } from './persistence/sorteosRepository.js';
import { createTaskRepository } from './persistence/taskRepository.js';
import { createSesionesRepository } from './persistence/sesionesRepository.js';
import { createTeletrabajoRepository } from './persistence/teletrabajoRepository.js';
import { createVinculogramaRepository } from './persistence/vinculogramaRepository.js';
import { createLicenciaSinSueldoRepository } from './persistence/licenciaSinSueldoRepository.js';
import { createTicketRestauranteConfigRepository } from './persistence/ticketRestauranteConfigRepository.js';
import { createEspecialesRecipientRepository } from './persistence/especialesRecipientRepository.js';
import { createTeletrabajoPuestosRepository } from './persistence/teletrabajoPuestosRepository.js';
import { createTeletrabajoGruposCoberturaRepository } from './persistence/teletrabajoGruposCoberturaRepository.js';
import { createJobPositionTranslationsRepository } from './persistence/jobPositionTranslationsRepository.js';
import { createCriteriosRrllRepository } from './persistence/criteriosRrllRepository.js';
import { createActaTypesRepository } from './persistence/actaTypesRepository.js';
import { createTicketRestauranteCalendarsRepository } from './persistence/ticketRestauranteCalendarsRepository.js';
import { createTicketRestaurantePeopleRepository } from './persistence/ticketRestaurantePeopleRepository.js';
import { createTicketRestauranteAbsencesRepository } from './persistence/ticketRestauranteAbsencesRepository.js';
import { createTicketRestauranteManutencionesRepository } from './persistence/ticketRestauranteManutencionesRepository.js';
import { createPresupuestosRepository } from './persistence/presupuestosRepository.js';
import { createLoteriaRepository } from './persistence/loteriaRepository.js';
import { createConfiguracionRepository } from './persistence/configuracionRepository.js';
import {
  getVacuumStatus as getVacuumStatusFromModule,
  vacuumDatabase as vacuumDatabaseFromModule,
  type VacuumMaintenanceDependencies,
  type VacuumResult,
  type VacuumStatus,
} from './persistence/vacuumMaintenance.js';
import {
  runDataIntegrityAudit as runDataIntegrityAuditFromModule,
  type DataIntegrityAuditDependencies,
  type DataIntegrityReport,
} from './persistence/dataIntegrityAudit.js';
import {
  createLocalBackupService,
  type LocalBackupService,
  type LocalBackupServiceDependencies,
} from './persistence/localBackupService.js';
import { DATABASE_HEARTBEAT_BLOCKED_MESSAGE } from './persistence/databaseLockManager.js';
import {
  createSqliteLockLifecycle,
  type DatabaseConnectivityIssuePayload,
  type DatabaseLockInfo,
} from './persistence/sqliteLockLifecycle.js';
import { assertDatabaseEnvironmentBeforeWrite, readDatabaseIdentity } from './persistence/databaseIdentity.js';
import { verifySqliteIntegrityReadOnly } from './persistence/sqliteIntegrityVerification.js';
import { createSqliteStageDiagnostic } from './persistence/sqliteStageDiagnostic.js';
import {
  createSqliteHealthBusyTracker,
  withTemporarySqliteBusyTimeout,
  SQLITE_HEALTH_BUSY_TIMEOUT_MS,
  SQLITE_HEALTH_BUSY_STATUS_MESSAGE,
} from './persistence/sqliteHealthContention.js';
import {
  describeSqliteRecoveryError,
  shouldWriteSqliteHealthDiagnostic,
  writeSqliteRecoveryDiagnostic,
  type SqliteRecoveryStage,
} from './persistence/sqliteRecoveryDiagnostics.js';
import { activateSqliteDatabase } from './persistence/databaseActivation.js';
import { backupExistingDatabase } from './persistence/emergencyDatabaseBackup.js';
import { forceReleaseDatabaseLockWithRecovery } from './persistence/databaseLockRecovery.js';
import {
  createPersistedRecordsRepository,
  type ConditionalPersistedRecordSaveResult,
  type ConditionalPersistedStorageRecord,
  type LocalStorageBackupPayload,
  type PersistedRecordSnapshot,
  type PersistedRecordsSnapshot,
  type PersistedRecordsTokenSnapshot,
  type PersistedStorageRecord,
  type PersistedStorageRecordSnapshot,
} from './persistence/persistedRecordsRepository.js';
import {
  SQLITE_BUSY_RETRY_DELAYS_MS,
  isSqliteBusyOrLockedError,
  isSqliteCorruptionError,
  isSqliteLockContentionError,
  isSqliteIoError,
  createSqliteHealthFileFailureTracker,
} from './persistence/sqliteOperationGuard.js';
import {
  isCountRow,
  isJsonObjectWithStringId,
  isUpdatedAtRow,
  readAllPersistedRecords,
  readPersistedRecordByKey,
} from './persistence/sqlitePersistenceHelpers.js';

export {
  clearDailyLocalBackupDirectory,
  clearSecondaryBackupDirectory,
  clearUpdatesDirectory,
  getDailyLocalBackupSettings,
  getSecondaryBackupDirectory,
  getUpdatesDirectory,
  setDailyLocalBackupDirectory,
  setDailyLocalBackupEnabled,
  setDailyLocalBackupRetentionDays,
  setSecondaryBackupDirectory,
  setUpdatesDirectory,
} from './persistence/runtimePreferences.js';
export type { DailyLocalBackupSettings } from './persistence/runtimePreferences.js';

const SQLITE_BUSY_TIMEOUT_MS = 15_000;

export type {
  ConditionalPersistedRecordSaveResult,
  ConditionalPersistedStorageRecord,
  LocalStorageBackupPayload,
  PersistedRecordSnapshot,
  PersistedRecordsSnapshot,
  PersistedRecordsTokenSnapshot,
  PersistedStorageRecord,
  PersistedStorageRecordSnapshot,
};

export type {
  SqliteTaskRecord,
  SqliteTaskRecordsSnapshot,
  SqliteTaskRecordsFilter,
  ConditionalSqliteTaskRecord,
} from './persistence/taskRepository.js';

export interface ConditionalSqliteTaskSaveResult {
  ok: boolean;
  status: DatabaseStatus;
  currentUpdatedAt: string | null;
  message: string;
}


export interface AtomicSessionWorkflowRecord {
  id: string;
  value: string;
  expectedUpdatedAt: string | null;
}

export interface AtomicSessionWorkflowActa {
  id: string;
  value: string;
  sourceSessionId: string;
}

export interface AtomicSessionWorkflowPayload {
  module: 'comite' | 'paritaria';
  session: AtomicSessionWorkflowRecord;
  tasks: AtomicSessionWorkflowRecord[];
  acta?: AtomicSessionWorkflowActa | null;
}

export interface AtomicSessionWorkflowResult {
  ok: boolean;
  status: DatabaseStatus;
  message: string;
}

export interface AtomicSessionHistoryImportTask {
  externalKey: string;
  id: string;
  value: string;
}

export interface AtomicSessionHistoryImportSession {
  externalKey: string;
  id: string;
  value: string;
  taskExternalKeys: string[];
}

export interface AtomicSessionHistoryImportPayload {
  module: 'comite' | 'paritaria';
  tasks: AtomicSessionHistoryImportTask[];
  sessions: AtomicSessionHistoryImportSession[];
}

export interface AtomicSessionHistoryImportResult {
  ok: boolean;
  status: DatabaseStatus;
  message: string;
  importedSessionCount: number;
  createdTaskCount: number;
}

export interface AtomicCoordinationWorkflowRecord {
  key: string;
  value: string;
  expectedUpdatedAt: string;
}

export interface AtomicCoordinationWorkflowPayload {
  meeting: AtomicCoordinationWorkflowRecord;
  index: AtomicCoordinationWorkflowRecord;
  tasks: AtomicSessionWorkflowRecord[];
}

export interface AtomicCoordinationWorkflowResult {
  ok: boolean;
  status: DatabaseStatus;
  message: string;
  meetingUpdatedAt?: string;
  indexUpdatedAt?: string;
}

export interface AtomicCoordinationTaskCreationPayload {
  meeting: AtomicCoordinationWorkflowRecord;
  index: AtomicCoordinationWorkflowRecord;
  task: { id: string; value: string };
}

export type AtomicCoordinationTaskCreationResult = AtomicCoordinationWorkflowResult;

export type {
  SqliteComiteSessionRecord,
  SqliteComiteSessionRecordsSnapshot,
  ConditionalSqliteComiteSessionRecord,
  SqliteParitariaSessionRecord,
  SqliteParitariaSessionRecordsSnapshot,
  ConditionalSqliteParitariaSessionRecord,
  SqliteActaRecord,
  SqliteActaRecordsSnapshot,
  ConditionalSqliteActaRecord,
} from './persistence/sesionesRepository.js';

export type {
  SqliteTeletrabajoRecord,
  SqliteTeletrabajoRecordsSnapshot,
  ConditionalSqliteTeletrabajoRecord,
  TeletrabajoBatchSaveResult,
} from './persistence/teletrabajoRepository.js';

export type {
  SqliteEmployeeRecord,
  SqliteEmployeeRecordsSnapshot,
  ConditionalSqliteEmployeeRecord,
  ConditionalSqliteEmployeeSaveResult,
  ConditionalSqliteEmployeeBatchSaveResult,
} from './persistence/employeeRepository.js';

export type {
  SqliteSorteosRecord,
  SqliteSorteosRecordsSnapshot,
  ConditionalSqliteSorteosSnapshot,
  ConditionalSqliteSorteosSaveResult,
} from './persistence/sorteosRepository.js';

export interface LocalBackupEntry {
  id: string;
  fileName: string;
  kind: 'sqlite' | 'json';
  path: string;
  sizeBytes: number;
  createdAt: string;
  isLiveCopy: boolean;
}

export interface RestoreLocalBackupResult {
  ok: boolean;
  status: DatabaseStatus;
  message: string;
}

export interface ForceReleaseDatabaseLockResult {
  ok: boolean;
  status: DatabaseStatus;
  message: string;
}

export type RecordLockOwnerInfo = RecordLockModuleOwnerInfo;
export type RecordLockPayload = RecordLockModulePayload;
export type RecordLockResult = RecordLockModuleResult;

export interface DatabaseStatus {
  ready: boolean;
  engine: 'better-sqlite3';
  phase: 'prepared' | 'active' | 'fallback' | 'error' | 'locked';
  path: string;
  schemaVersion: number;
  isDefaultPath: boolean;
  lockPath: string;
  lock?: DatabaseLockInfo;
  message?: string;
  applicationId?: string;
  databaseUuid?: string;
  databaseCreatedAt?: string;
  environment?: string;
}

export interface DatabaseHealthCheckResult {
  ok: boolean;
  status: DatabaseStatus;
  checkedAt: string;
  message: string;
}

let ownerId = createVolatileOwnerId();

let database: Database | null = null;
let status: DatabaseStatus | null = null;
// Solo un health-check posterior a la finalización de la operación IPC fallida
// puede cerrar y reabrir la conexión. Nunca repetir la sentencia que falló.
let sqliteIoRecoveryRequired = false;
// Los errores compatibles con corrupción requieren un preflight read-only.
// Mientras no pase, no se habilitan escrituras ni se ordena restaurar backups.
let sqliteSuspectedCorruption = false;

export type { DatabaseConnectivityIssuePayload, DatabaseLockInfo } from './persistence/sqliteLockLifecycle.js';

// --- Mantenimiento de la base: VACUUM ---------------------------------

export type { VacuumResult, VacuumStatus } from './persistence/vacuumMaintenance.js';

export async function vacuumDatabaseNow(): Promise<VacuumResult> {
  return vacuumDatabaseFromModule(createVacuumMaintenanceDependencies(), 'manual');
}

export async function getVacuumStatus(): Promise<VacuumStatus> {
  return getVacuumStatusFromModule(createVacuumMaintenanceDependencies());
}

function createVacuumMaintenanceDependencies(): VacuumMaintenanceDependencies {
  return {
    getDatabase: () => database,
    getStatus: getSqliteStatus,
    acquireLock,
    releaseLock,
    getLockPath,
    startDatabaseLockHeartbeat,
    isLockContentionError: isSqliteLockContentionError,
  };
}

// --- Diagnóstico de integridad de datos (solo lectura) -----------------

export type { DataIntegrityReport } from './persistence/dataIntegrityAudit.js';

export async function runDataIntegrityAuditNow(): Promise<DataIntegrityReport> {
  return runDataIntegrityAuditFromModule(createDataIntegrityAuditDependencies());
}

function createDataIntegrityAuditDependencies(): DataIntegrityAuditDependencies {
  return {
    getDatabase: () => database,
    getStatus: getSqliteStatus,
    listLocalBackups: () => listLocalBackups(),
  };
}

// --- Copias de respaldo locales ---------------------------------------
// A diferencia de las dependencias de VACUUM (sin estado), el servicio de
// copias locales mantiene una cola y un temporizador de debounce internos,
// así que se instancia una única vez y se reutiliza en todas las llamadas.

let localBackupServiceInstance: LocalBackupService | null = null;
let backupStateObserver: LocalBackupServiceDependencies['onBackupStateChanged'];

export function setSqliteBackupStateObserver(observer: LocalBackupServiceDependencies['onBackupStateChanged']): void {
  backupStateObserver = observer;
}

function createLocalBackupServiceDependencies(): LocalBackupServiceDependencies {
  return {
    getDatabase: () => database,
    getStatus: getSqliteStatus,
    acquireLock,
    releaseLock,
    getLockPath,
    startDatabaseLockHeartbeat,
    isLockContentionError: isSqliteLockContentionError,
    migrateLocalStorageSnapshot,
    readAllPersistedRecords,
    withDatabaseOperationLock,
    backupExistingDatabase,
    closeDatabaseAndReleaseLock,
    activateDatabase,
    onBackupStateChanged: snapshot => backupStateObserver?.(snapshot),
  };
}

function getLocalBackupService(): LocalBackupService {
  if (!localBackupServiceInstance) {
    localBackupServiceInstance = createLocalBackupService(createLocalBackupServiceDependencies());
  }
  return localBackupServiceInstance;
}

/** Diagnóstico local sin realizar E/S ni iniciar el servicio de copias. */
export function getSqliteRestartBackupSnapshot(): ReturnType<LocalBackupService['getRestartSafetySnapshot']> {
  return localBackupServiceInstance?.getRestartSafetySnapshot() ?? {
    activeBackupOperations: 0, queuedBackupOperations: 0, pendingBackupRevisions: 0,
  };
}

// --- Bloqueo de la base compartida (SMB) ------------------------------
// La fachada singleton de lock/heartbeat vive en sqliteLockLifecycle.ts.
// Aquí se mantienen únicamente las operaciones que dependen del estado vivo
// de sqlitePersistence (p. ej. liberación manual + reactivación de la base).

const sqliteLockLifecycle = createSqliteLockLifecycle(() => ownerId);

const {
  acquireLock,
  acquireStartupLock,
  assertDatabaseWritesAllowed,
  getLockInfoPath,
  getLockPath,
  isDatabaseWriteBlockedByHeartbeat,
  clearHeartbeatBlock,
  readLock,
  isLockStale,
  releaseLock,
  startDatabaseLockHeartbeat,
  withDatabaseOperationLock,
} = sqliteLockLifecycle;

export function setDatabaseConnectivityIssueNotifier(
  notifier: ((payload: DatabaseConnectivityIssuePayload) => void) | null,
): void {
  sqliteLockLifecycle.setConnectivityIssueNotifier(notifier);
}

export async function getCurrentDatabaseLockInfo(): Promise<DatabaseLockInfo | null> {
  const currentStatus = getSqliteStatus();
  return readLock(currentStatus.lockPath);
}

/**
 * Libera administrativamente únicamente un lock de sesión CADUCADO.
 * Vuelve a validar su identidad y heartbeat antes de eliminar metadatos.
 * Ante cambios o errores SMB conserva el directorio y rechaza la liberación.
 * La acción sigue requiriendo confirmación del usuario en Ajustes.
 */
export async function forceReleaseDatabaseLock(): Promise<ForceReleaseDatabaseLockResult> {
  if (getTraccionEnvironment() === 'test') {
    try {
      // Si test apunta por error a producción, nunca renombrar ni borrar
      // su owner.json mediante las herramientas de administración.
      assertDatabaseEnvironmentBeforeWrite(getSqliteStatus().path, 'test');
    } catch {
      return { ok: false, status: getSqliteStatus(),
        message: 'No se libera el lock: no se ha podido verificar una SQLite del entorno PRUEBAS.' };
    }
  }
  return forceReleaseDatabaseLockWithRecovery({
    getStatus: getSqliteStatus,
    readLock,
    getLockInfoPath,
    isLockStale,
    isDatabaseActive: () => database !== null,
    getConfiguredDirectory: getConfiguredDatabaseDirectory,
    activateDatabase,
    setStatus: (nextStatus) => {
      status = nextStatus;
    },
    errorMessage,
  });
}

function resetRepositoryMigrationState(): void {
  taskModule.resetMigrationState();
  employeeModule.resetMigrationState();
  sorteosModule.resetMigrationState();
  sesionesModule.resetMigrationState();
  teletrabajoModule.resetMigrationState();
}

function closeDatabase(): void {
  healthBusyTracker.reset();
  if (database) {
    database.close();
    database = null;
  }
  resetRepositoryMigrationState();
}

function suspendDatabaseAfterIoError(error: unknown, suspectedCorruption = false): void {
  if (sqliteIoRecoveryRequired) return;
  sqliteIoRecoveryRequired = true;
  sqliteSuspectedCorruption = suspectedCorruption;
  const previous = getSqliteStatus();
  status = {
    ...previous,
    ready: false,
    phase: 'fallback',
    message: suspectedCorruption
      ? `SQLite ha devuelto un posible error de integridad (${error instanceof Error ? error.message : String(error)}). Edición bloqueada hasta comprobar de forma segura el archivo compartido. No restaures una copia ni repitas guardados inciertos sin verificarlo.`
      : `Se ha interrumpido el acceso a SQLite (${error instanceof Error ? error.message : String(error)}). Se bloquea la edición hasta reabrir y verificar la base compartida. No repitas operaciones de guardado cuyo resultado sea incierto.`,
  };
  console.error(suspectedCorruption
    ? '[sqlite] Posible corrupción: conexión suspendida hasta quick_check e identidad verificados.'
    : '[sqlite] Error de E/S: conexión suspendida hasta recuperación verificada.', error);
}

async function recoverDatabaseAfterIoError(): Promise<void> {
  if (!sqliteIoRecoveryRequired) return;
  const previous = getSqliteStatus();
  const startedAt = Date.now();
  let stage: SqliteRecoveryStage = 'cierre';
  const queue = getSqliteIpcQueueDiagnostics();
  const log = (outcome: 'started' | 'ok' | 'failed', error?: unknown): void => {
    writeSqliteRecoveryDiagnostic({
      event: 'recovery', outcome, stage, durationMs: Date.now() - startedAt,
      recoveryRequired: sqliteIoRecoveryRequired, queue,
      ...(error === undefined ? {} : describeSqliteRecoveryError(error)),
    });
  };
  // Registrar el inicio ANTES de cualquier llamada síncrona potencialmente
  // bloqueante: si Electron no vuelve, quedará identificada la última etapa.
  try {
    log('started');
    // La cola IPC garantiza que ninguna escritura anterior siga en curso.
    // No modificar aquí el protocolo de cierre y reapertura existente.
    closeDatabase();

    if (sqliteSuspectedCorruption) {
      stage = 'verificacion';
      log('started');
      if (!previous.databaseUuid || !previous.applicationId || !previous.environment) {
        throw new Error('No hay identidad SQLite suficiente para una recuperación automática segura.');
      }
      const expectedIdentity = {
        databaseUuid: previous.databaseUuid,
        applicationId: previous.applicationId,
        environment: previous.environment,
        schemaVersion: previous.schemaVersion,
      };
      if (!process.parentPort && getTraccionEnvironment() === 'test' && process.env.TRACCION_SQLITE_ENGINE_EXPERIMENT === '1') {
        const { verifyIntegrityInWorker } = await import('./sqliteIntegrityWorkerClient.js');
        await verifyIntegrityInWorker(previous.path, expectedIdentity);
      } else {
        verifySqliteIntegrityReadOnly(previous.path, expectedIdentity);
      }
    }

    stage = 'reapertura';
    log('started');
    const recovered = await activateDatabase(path.dirname(previous.path), false, null);
    stage = 'validacion-identidad';
    log('started');
    if (recovered.databaseUuid !== previous.databaseUuid ||
        recovered.applicationId !== previous.applicationId ||
        recovered.environment !== previous.environment ||
        recovered.schemaVersion !== previous.schemaVersion) {
      closeDatabase();
      throw new Error('La identidad o el esquema de SQLite ha cambiado. No se reactivará la edición.');
    }

    sqliteIoRecoveryRequired = false;
    sqliteSuspectedCorruption = false;
    log('ok');
  } catch (error) {
    log('failed', error);
    throw error;
  }
}

async function closeDatabaseAndReleaseLock(): Promise<void> {
  closeDatabase();
}

async function activateDatabase(
  directoryPath: string,
  isDefaultPath: boolean,
  sourceDatabasePath: string | null,
  bindSelectedTestDirectory = false,
): Promise<DatabaseStatus> {
  const activated = await activateSqliteDatabase(
    directoryPath,
    isDefaultPath,
    sourceDatabasePath,
    {
      ownerId,
      busyTimeoutMs: SQLITE_BUSY_TIMEOUT_MS,
      getLockPath,
      acquireStartupLock,
      startDatabaseLockHeartbeat,
      releaseLock,
    },
    bindSelectedTestDirectory,
  );
  database = activated.database;
  status = activated.status;
  nextStartupReconnectAt = 0;
  healthBusyTracker.reset();
  return status;
}

export async function initializeSqlitePersistence(): Promise<DatabaseStatus> {
  if (status) {
    return status;
  }

  // Resolver el ownerId estable antes de cualquier operación con la base.
  // Esto permite limpiar los editing_locks propios de sesiones anteriores.
  ownerId = await resolveStableOwnerId();

  const configured = await getConfiguredDatabaseDirectory();
  const databasePath = getDatabasePathForDirectory(configured.directoryPath);
  const lockPath = getLockPath(databasePath);

  const activationStartedAt = Date.now();
  try {
    return await activateDatabase(configured.directoryPath, configured.isDefaultPath, null);
  } catch (error) {
    writeSqliteRecoveryDiagnostic({ event: 'health', outcome: 'failed', stage: 'activacion',
      durationMs: Date.now() - activationStartedAt, recoveryRequired: false,
      ...describeSqliteRecoveryError(error) });
    // La consulta de metadatos también puede fallar cuando SMB oculta
    // temporalmente owner.json. No permitir que este segundo error se escape
    // del catch: antes dejaba el splash colgado sin crear la ventana principal.
    let currentLock: DatabaseLockInfo | null = null;
    let lockInspectionError: string | null = null;
    try {
      currentLock = await readLock(lockPath);
    } catch (inspectionError) {
      lockInspectionError = inspectionError instanceof Error ? inspectionError.message : String(inspectionError);
      console.warn('[sqlite-startup] Bloqueo no verificable; conservamos edición suspendida.', inspectionError);
    }
    status = {
      ready: false,
      engine: 'better-sqlite3',
      phase: isSqliteCorruptionError(error)
        ? 'error'
        : lockInspectionError || (error instanceof Error && error.message.startsWith('Base ocupada'))
          ? 'locked'
          : 'fallback',
      path: databasePath,
      schemaVersion: 0,
      isDefaultPath: configured.isDefaultPath,
      lockPath,
      lock: currentLock ?? undefined,
      message: isSqliteCorruptionError(error)
        ? `Base de datos SQLite dañada: ${error instanceof Error ? error.message : 'error desconocido'}. Restaura una copia de seguridad antes de seguir trabajando.`
        : `${error instanceof Error ? error.message : 'SQLite no disponible.'}` +
          (lockInspectionError ? ` El bloqueo compartido no es verificable: ${lockInspectionError}` : '') +
          (configured.isDefaultPath
            ? ' Configura la base compartida en Ajustes. La edición permanece bloqueada.'
            : ' TrAcción reintentará la conexión; la edición permanece bloqueada.'),
    };
  }

  return getSqliteStatus();
}

function requireDatabase(): Database {
  if (!database) {
    throw new Error('SQLite no está inicializado.');
  }

  return database;
}

async function safeDatabaseOperation<T>(
  operation: () => T,
  fallback: (status: DatabaseStatus, message: string) => T,
): Promise<T> {
  if (sqliteIoRecoveryRequired) {
    throw new Error('SQLite suspendida tras un error de E/S. Espera la recuperación verificada de la base compartida.');
  }
  if (healthBusyTracker.isDegraded()) {
    // No repetir lecturas ni escrituras sobre un handle cuyo esquema lleva
    // varios health-checks fallando; solo el propio health-check lo rehabilita.
    throw new Error(SQLITE_HEALTH_BUSY_STATUS_MESSAGE);
  }
  const currentStatus = getSqliteStatus();
  // Los repositorios ya devuelven su fallback cuando la base no está activa.
  // No intentar crear/adquirir locks en una ruta no validada durante arranque.
  if (!currentStatus.ready || currentStatus.phase !== 'active' || currentStatus.isDefaultPath) {
    return fallback(currentStatus, currentStatus.message ?? 'SQLite no disponible.');
  }

  for (let attempt = 0; attempt <= SQLITE_BUSY_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await withDatabaseOperationLock(currentStatus.path, async () => operation());
    } catch (error) {
      if (isSqliteIoError(error)) {
        suspendDatabaseAfterIoError(error);
        throw error;
      }
      if (isSqliteCorruptionError(error)) {
        // Una interrupción SMB puede confundirse con corrupción: no dar por
        // dañado el fichero sin un quick_check read-only y verificación de identidad.
        // La sentencia fallida nunca se reintenta automáticamente.
        suspendDatabaseAfterIoError(error, true);
        const nextStatus = getSqliteStatus();
        return fallback(nextStatus, nextStatus.message ?? 'Integridad SQLite pendiente de verificación.');
      }

      const isLastAttempt = attempt === SQLITE_BUSY_RETRY_DELAYS_MS.length;
      if (!isSqliteBusyOrLockedError(error) || isLastAttempt) {
        throw error;
      }

      const delayMs = SQLITE_BUSY_RETRY_DELAYS_MS[attempt];
      console.warn(
        `[sqlite] Operación ocupada (intento ${attempt + 1}/${SQLITE_BUSY_RETRY_DELAYS_MS.length + 1}), reintentando en ${delayMs} ms.`,
      );
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs);
      });
    }
  }

  // Inalcanzable: el bucle siempre retorna o lanza en la última iteración.
  throw new Error('safeDatabaseOperation: estado inesperado.');
}

async function safeDatabaseMigrationOperation<T>(
  operation: () => T,
  fallback: (status: DatabaseStatus, message: string) => T,
): Promise<T> {
  return runCurrentSqliteIpcAsWrite(() => safeDatabaseOperation(operation, fallback));
}

// PR9B: el contador es local al proceso y solo decide si solicitar una reapertura
// ya serializada. Nunca reintenta automáticamente escrituras inciertas.
const healthFileFailureTracker = createSqliteHealthFileFailureTracker();
const healthBusyTracker = createSqliteHealthBusyTracker();
// Una conexión que falló DURANTE el arranque no se recuperaba: el health-check
// anterior solo podía verificar un handle que ya estuviese activo.
const STARTUP_RECONNECT_INTERVAL_MS = 30_000;
let nextStartupReconnectAt = 0;

export async function checkSqliteHealth(): Promise<DatabaseHealthCheckResult> {
  const checkedAt = new Date().toISOString();
  const healthStartedAt = Date.now();
  const healthQueue = getSqliteIpcQueueDiagnostics();
  const writeHealthDiagnostic = (outcome: 'ok' | 'failed' | 'skipped', stage: SqliteRecoveryStage, error?: unknown) => {
    const durationMs = Date.now() - healthStartedAt;
    if (!shouldWriteSqliteHealthDiagnostic(outcome, durationMs)) return;
    writeSqliteRecoveryDiagnostic({
      event: 'health', outcome, stage, durationMs,
      recoveryRequired: sqliteIoRecoveryRequired,
      queue: healthQueue,
      ...(error === undefined ? {} : describeSqliteRecoveryError(error)),
    });
  };
  const queue = getSqliteIpcQueueDiagnostics();
  // El health-check debe ejecutarse en la cola IPC: una escritura que agotó
  // el timeout sigue activa y no puede coexistir con el cierre/reapertura.
  if (queue.timedOut) {
    writeHealthDiagnostic('skipped', 'sin-etapa');
    return {
      ok: false,
      status: getSqliteStatus(),
      checkedAt,
      message: `Operación SQLite indeterminada todavía en ejecución: ${queue.runningOperation ?? 'desconocida'}.`,
    };
  }
  if (sqliteIoRecoveryRequired) {
    try {
      await recoverDatabaseAfterIoError();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      writeHealthDiagnostic('failed', 'sin-etapa', error);
      status = { ...getSqliteStatus(), ready: false, phase: 'fallback', message: `Recuperación SQLite pendiente (edición bloqueada): ${message}` };
      return { ok: false, status: getSqliteStatus(), checkedAt, message: status.message ?? message };
    }
  }
  // Reintentar la activación después de un fallo de arranque, pero solo
  // desde la cola IPC y sin reenviar escrituras inciertas. La validación de
  // identidad y esquema sigue siendo la misma que durante el arranque.
  const initialUnavailable = status;
  if (initialUnavailable && !initialUnavailable.ready &&
      (initialUnavailable.phase === 'locked' || initialUnavailable.phase === 'fallback') &&
      !initialUnavailable.isDefaultPath && !sqliteIoRecoveryRequired &&
      Date.now() >= nextStartupReconnectAt) {
    nextStartupReconnectAt = Date.now() + STARTUP_RECONNECT_INTERVAL_MS;
    try {
      await activateDatabase(path.dirname(initialUnavailable.path), false, null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // No arrastrar un propietario de un intento anterior: el nuevo fallo
      // puede ser de identidad o permisos, no de contención.
      let currentLock: DatabaseLockInfo | null = null;
      try { currentLock = await readLock(initialUnavailable.lockPath); } catch { /* no asumir lock libre */ }
      status = { ...initialUnavailable, ready: false, lock: currentLock ?? undefined, message:
        `SQLite compartida todavía no disponible: ${message}. Se reintentará la conexión sin habilitar escrituras.` };
      writeHealthDiagnostic('failed', 'activacion', error);
    }
  }

  // Consultar el estado interno, no la proyección temporal 'locked' del
  // getter: la verificación es la única que puede levantar el bloqueo.
  const currentStatus = status ?? getSqliteStatus();

  if (!currentStatus.ready || currentStatus.phase !== 'active' || currentStatus.isDefaultPath) {
    writeHealthDiagnostic('skipped', 'sin-etapa');
    return {
      ok: false,
      status: currentStatus,
      checkedAt,
      message:
        currentStatus.message ??
        (currentStatus.isDefaultPath
          ? 'No hay una base SQLite compartida activa.'
          : 'SQLite no está activa.'),
    };
  }

  if (!healthBusyTracker.shouldProbe(performance.now())) {
    writeHealthDiagnostic('skipped', 'sin-etapa');
    return {
      ok: false,
      status: getSqliteStatus(),
      checkedAt,
      message: `${SQLITE_HEALTH_BUSY_STATUS_MESSAGE} Nueva comprobación aplazada para evitar bloquear Electron.`,
    };
  }

  // Un timeout IPC no cancela la operación SQLite subyacente. Una consulta
  // SELECT 1 desde este canal podría dar un falso positivo de recuperación
  // mientras una escritura anterior sigue bloqueada o con resultado incierto.
  const diagnostic = createSqliteStageDiagnostic('health');
  try {
    const databaseStats = await diagnostic.stageAsync('archivo', () => stat(currentStatus.path));
    healthFileFailureTracker.reset();
    if (!databaseStats.isFile()) {
      throw new Error('La ruta configurada ya no apunta a un fichero SQLite.');
    }

    const db = requireDatabase();
    // La lectura real del esquema puede agotar 15 s de busy_timeout y congelar
    // repetidamente el proceso principal. Reducir el límite SOLO durante esta
    // comprobación y restaurarlo incluso si SQLITE_BUSY lanza una excepción.
    // Las escrituras conservan su timeout original y no se reintentan aquí.
    const identity = withTemporarySqliteBusyTimeout(db, SQLITE_HEALTH_BUSY_TIMEOUT_MS, () => {
      diagnostic.stage('consulta', () => db.prepare('SELECT 1 AS ok').get());
      const schemaVersion = diagnostic.stage('esquema', () => readCurrentSchemaVersion(db));
      if (schemaVersion !== CURRENT_SCHEMA_VERSION) {
        throw new Error(
          `Schema SQLite inesperado: v${schemaVersion}; se esperaba v${CURRENT_SCHEMA_VERSION}.`,
        );
      }
      return diagnostic.stage('identidad', () => readDatabaseIdentity(db));
    });
    if (!identity || !currentStatus.databaseUuid || identity.databaseUuid !== currentStatus.databaseUuid) {
      throw new Error('La identidad de la base SQLite ha cambiado durante la sesión.');
    }
    if (identity.applicationId !== currentStatus.applicationId || identity.environment !== currentStatus.environment) {
      throw new Error('Los metadatos de la base SQLite ya no coinciden con la base validada al iniciar.');
    }

    healthBusyTracker.reset();
    // Esta comprobación se ejecuta dentro de la cola IPC, después de
    // comprobar fichero, SELECT, esquema e identidad. Nunca rehabilitar
    // escrituras si sigue pendiente una E/S de heartbeat anterior.
    if (!diagnostic.stage('bloqueo-heartbeat', () => clearHeartbeatBlock())) {
      writeHealthDiagnostic('failed', 'bloqueo-heartbeat');
      return {
        ok: false,
        status: getSqliteStatus(),
        checkedAt,
        message: 'Recuperación pendiente: todavía hay una comprobación del bloqueo SQLite en curso.',
      };
    }

    writeHealthDiagnostic('ok', 'bloqueo-heartbeat');
    return {
      ok: true,
      status: getSqliteStatus(),
      checkedAt,
      message: 'Conexión con la base compartida verificada.',
    };
  } catch (error) {
    const failedStage = diagnostic.snapshot().failedStage;
    // SOLO errores de stat compatibles con red caída: tras tres fallos
    // consecutivos activar la recuperación existente (en el siguiente check).
    // Una comprobación exitosa reinicia el contador antes de tocar SQLite.
    let recurrentFileFailure = false;
    if (failedStage === 'archivo') {
      recurrentFileFailure = healthFileFailureTracker.observe(error);
    } else {
      healthFileFailureTracker.reset();
    }
    if (isSqliteBusyOrLockedError(error) &&
        (failedStage === 'consulta' || failedStage === 'esquema' || failedStage === 'identidad')) {
      healthBusyTracker.observeBusy(performance.now());
    } else {
      healthBusyTracker.reset();
    }
    if (isSqliteIoError(error) || recurrentFileFailure) suspendDatabaseAfterIoError(error);
    writeHealthDiagnostic('failed', (failedStage as SqliteRecoveryStage | null) ?? 'sin-etapa', error);
    // El mensaje original de better-sqlite3 puede ser "database is locked"
    // sin incluir SQLITE_BUSY. Informar explícitamente del código solo en
    // el health-check para distinguir contención de una caída de SMB.
    const isBusy = isSqliteBusyOrLockedError(error);
    const message =
      error instanceof Error
        ? `No se puede verificar la base SQLite compartida: ${isBusy ? 'SQLITE_BUSY: ' : ''}${error.message}`
        : 'No se puede verificar la base SQLite compartida.';
    return {
      ok: false,
      status: getSqliteStatus(),
      checkedAt,
      message,
    };
  } finally {
    diagnostic.finish();
  }
}

export function getSqliteStatus(): DatabaseStatus {
  const fallbackPath = getDatabasePathForDirectory(getDefaultDatabaseDirectory());

  if (status?.ready && status.phase === 'active' && healthBusyTracker.isDegraded()) {
    return { ...status, ready: false, phase: 'locked', message: SQLITE_HEALTH_BUSY_STATUS_MESSAGE };
  }

  if (status?.ready && status.phase === 'active' && isDatabaseWriteBlockedByHeartbeat()) {
    return {
      ...status,
      message: DATABASE_HEARTBEAT_BLOCKED_MESSAGE,
    };
  }

  return (
    status ?? {
      ready: false,
      engine: 'better-sqlite3',
      phase: 'prepared',
      path: fallbackPath,
      schemaVersion: 0,
      isDefaultPath: true,
      lockPath: getLockPath(fallbackPath),
    }
  );
}

export function enqueueLocalBackup(reason: string): void {
  getLocalBackupService().enqueueLocalBackup(reason);
}

export async function createShutdownLocalBackup() {
  return getLocalBackupService().createShutdownLocalBackup();
}

export async function createManualLocalBackup(): Promise<void> {
  await getLocalBackupService().createManualLocalBackup();
}

function getTaskRecordsUpdatedAt(db: Database): string | null {
  const row = db.prepare('SELECT MAX(updated_at) AS updated_at FROM task_records').get();
  return isUpdatedAtRow(row) ? row.updated_at : null;
}

const persistedRecordsModule = createPersistedRecordsRepository({
  ownerId: () => ownerId,
  getSqliteStatus,
  requireDatabase,
  safeDatabaseOperation,
  isDatabaseWriteBlockedByHeartbeat,
  assertDatabaseWritesAllowed,
  withDatabaseOperationLock,
  enqueueLocalBackup,
  getTaskRecordsUpdatedAt,
});

const {
  updateRefreshMetadata,
  savePersistedRecord,
  savePersistedRecordIfUnchanged,
  savePersistedRecordsIfUnchanged,
  migrateLocalStorageSnapshot,
  getPersistedRecordSnapshot,
  loadPersistedRecordsHydrationSnapshot,
  loadPersistedRecordsSnapshot,
  getPersistedRecordsTokenSnapshot,
} = persistedRecordsModule;

export {
  savePersistedRecord,
  savePersistedRecordIfUnchanged,
  savePersistedRecordsIfUnchanged,
  migrateLocalStorageSnapshot,
  getPersistedRecordSnapshot,
  loadPersistedRecordsHydrationSnapshot,
  loadPersistedRecordsSnapshot,
  getPersistedRecordsTokenSnapshot,
};

export async function createLocalStorageBackup(
  payload: LocalStorageBackupPayload,
): Promise<DatabaseStatus> {
  return safeDatabaseOperation(
    () => {
      assertDatabaseWritesAllowed();
      const currentStatus = getSqliteStatus();
      if (!currentStatus.ready || currentStatus.phase === 'locked') {
        return currentStatus;
      }

      const records = payload.records.filter(
        (record): record is PersistedStorageRecord =>
          typeof record.key === 'string' && typeof record.value === 'string',
      );
      const db = requireDatabase();
      const createBackupTransaction = db.transaction(() => {
        db.prepare(
          'INSERT INTO local_storage_backups (created_at, payload_json) VALUES (?, ?)',
        ).run(new Date().toISOString(), JSON.stringify({ records }));
        pruneLocalStorageBackups(db);
      });
      createBackupTransaction();
      enqueueLocalBackup('local-storage-backup');

      return currentStatus;
    },
    (nextStatus) => nextStatus,
  );
}

export async function listLocalBackups(): Promise<LocalBackupEntry[]> {
  return getLocalBackupService().listLocalBackups();
}

export async function restoreLocalBackup(fileName: string): Promise<RestoreLocalBackupResult> {
  if (getTraccionEnvironment() === 'test') {
    // Habilitar restauraciones test requiere auditoría específica de orígenes
    // y destinos: por ahora ninguna copia puede reemplazar la SQLite real.
    return { ok: false, status: getSqliteStatus(),
      message: 'La restauración de copias está desactivada en el entorno PRUEBAS.' };
  }
  return getLocalBackupService().restoreLocalBackup(fileName);
}


function createJsonModuleRepository(
  tableName: string,
  legacyKey: string,
  moduleLabel: string,
  getMigrationDone: () => boolean,
  setMigrationDone: (value: boolean) => void,
) {
  return createSimpleJsonModuleRepository(
    {
      tableName,
      legacyKey,
      moduleLabel,
      getMigrationDone,
      setMigrationDone,
    },
    {
      safeDatabaseOperation,
      safeDatabaseMigrationOperation,
      getSqliteStatus,
      requireDatabase,
      isUpdatedAtRow,
      updateRefreshMetadata,
      enqueueLocalBackup,
      assertDatabaseWritesAllowed,
      isDatabaseWriteBlockedByHeartbeat,
    },
  );
}

const teletrabajoModule = createTeletrabajoRepository({
  safeDatabaseOperation,
  getSqliteStatus,
  requireDatabase,
  isUpdatedAtRow,
  updateRefreshMetadata,
  enqueueLocalBackup,
  assertDatabaseWritesAllowed,
  isDatabaseWriteBlockedByHeartbeat,
});
const {
  loadTeletrabajoRecordsSnapshot,
  saveTeletrabajoRecordIfUnchanged,
  saveTeletrabajoRecordsIfUnchanged,
} = teletrabajoModule;
export {
  loadTeletrabajoRecordsSnapshot,
  saveTeletrabajoRecordIfUnchanged,
  saveTeletrabajoRecordsIfUnchanged,
};

const sesionesModule = createSesionesRepository({
  safeDatabaseOperation,
  getSqliteStatus,
  requireDatabase,
  isUpdatedAtRow,
  updateRefreshMetadata,
  enqueueLocalBackup,
  assertDatabaseWritesAllowed,
  isDatabaseWriteBlockedByHeartbeat,
});
const {
  loadComiteSessionRecordsSnapshot,
  saveComiteSessionRecordIfUnchanged,
  loadParitariaSessionRecordsSnapshot,
  saveParitariaSessionRecordIfUnchanged,
  loadActaRecordsSnapshot,
  saveActaRecordIfUnchanged,
} = sesionesModule;
export {
  loadComiteSessionRecordsSnapshot,
  saveComiteSessionRecordIfUnchanged,
  loadParitariaSessionRecordsSnapshot,
  saveParitariaSessionRecordIfUnchanged,
  loadActaRecordsSnapshot,
  saveActaRecordIfUnchanged,
};


export async function closeSessionWorkflowAtomically(
  payload: AtomicSessionWorkflowPayload,
): Promise<AtomicSessionWorkflowResult> {
  return safeDatabaseOperation(
    () => {
      const currentStatus = getSqliteStatus();
      if (
        !currentStatus.ready ||
        currentStatus.phase !== 'active' ||
        isDatabaseWriteBlockedByHeartbeat()
      ) {
        return {
          ok: false,
          status: currentStatus,
          message:
            currentStatus.message ??
            'SQLite no está activo. No se puede cerrar la sesión de forma segura.',
        };
      }

      assertDatabaseWritesAllowed();
      const db = requireDatabase();
      const sessionTable =
        payload.module === 'comite' ? 'comite_session_records' : 'paritaria_session_records';

      const result = db.transaction((): AtomicSessionWorkflowResult => {
        const readUpdatedAt = (tableName: string, id: string): string | null => {
          const row = db
            .prepare(`SELECT updated_at FROM ${tableName} WHERE id = ? AND deleted_at IS NULL`)
            .get(id);
          return isUpdatedAtRow(row) ? row.updated_at : null;
        };

        const currentSessionUpdatedAt = readUpdatedAt(sessionTable, payload.session.id);
        if (currentSessionUpdatedAt !== payload.session.expectedUpdatedAt) {
          return {
            ok: false,
            status: currentStatus,
            message:
              'La sesión ha sido modificada por otro usuario. Recarga antes de cerrarla.',
          };
        }

        for (const task of payload.tasks) {
          const conflictingEditor = findForeignTaskEditingLock(db, task.id, ownerId);
          if (conflictingEditor) {
            return {
              ok: false,
              status: currentStatus,
              message: `No se puede cerrar la sesión: la tarea está siendo editada por ${conflictingEditor.ownerName}@${conflictingEditor.machineName}.`,
            };
          }
          const currentTaskUpdatedAt = readUpdatedAt('task_records', task.id);
          if (currentTaskUpdatedAt !== task.expectedUpdatedAt) {
            return {
              ok: false,
              status: currentStatus,
              message:
                'Una de las tareas tratadas ha sido modificada por otro usuario. Recarga antes de cerrar la sesión.',
            };
          }
        }

        if (payload.acta) {
          const existingRows = db
            .prepare('SELECT value_json FROM acta_records WHERE deleted_at IS NULL')
            .all() as Array<{ value_json?: unknown }>;
          const existingActa = existingRows.some((row) => {
            if (typeof row.value_json !== 'string') {
              return false;
            }
            try {
              const parsed = JSON.parse(row.value_json) as { sourceSessionId?: unknown };
              return parsed.sourceSessionId === payload.acta?.sourceSessionId;
            } catch {
              return false;
            }
          });
          if (existingActa) {
            return {
              ok: false,
              status: currentStatus,
              message:
                'Ya existe un acta vinculada a esta sesión. Recarga antes de continuar.',
            };
          }
        }

        const parseRecordMeta = (value: string) => {
          let parsed: Record<string, unknown> = {};
          try {
            const candidate = JSON.parse(value);
            if (candidate && typeof candidate === 'object') {
              parsed = candidate as Record<string, unknown>;
            }
          } catch {
            // La validación funcional se realiza en renderer/store; aquí solo protegemos atomicidad.
          }
          const now = new Date().toISOString();
          return {
            createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : now,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : now,
            deletedAt: typeof parsed.deletedAt === 'string' ? parsed.deletedAt : null,
          };
        };

        const updateExisting = (
          tableName: string,
          record: AtomicSessionWorkflowRecord,
        ): void => {
          const meta = parseRecordMeta(record.value);
          const updateResult = db
            .prepare(
              `UPDATE ${tableName}
               SET value_json = ?, updated_at = ?, deleted_at = ?
               WHERE id = ? AND updated_at = ?`,
            )
            .run(
              record.value,
              meta.updatedAt,
              meta.deletedAt,
              record.id,
              record.expectedUpdatedAt,
            );
          if (updateResult.changes !== 1) {
            throw new Error('Conflicto de concurrencia durante el cierre de la sesión.');
          }
        };

        updateExisting(sessionTable, payload.session);
        for (const task of payload.tasks) {
          updateExisting('task_records', task);
        }

        if (payload.acta) {
          const meta = parseRecordMeta(payload.acta.value);
          const insertResult = db
            .prepare(
              `INSERT INTO acta_records (id, value_json, created_at, updated_at, deleted_at)
               VALUES (?, ?, ?, ?, ?)`,
            )
            .run(
              payload.acta.id,
              payload.acta.value,
              meta.createdAt,
              meta.updatedAt,
              meta.deletedAt,
            );
          if (insertResult.changes !== 1) {
            throw new Error('No se ha podido crear el acta asociada.');
          }
        }

        const refreshUpdatedAt = new Date().toISOString();
        updateRefreshMetadata(db, refreshUpdatedAt);
        return {
          ok: true,
          status: currentStatus,
          message: 'Sesión, tareas y acta actualizadas de forma atómica.',
        };
      })();

      if (result.ok) {
        enqueueLocalBackup(`close:${payload.module}_session_workflow`);
      }
      return result;
    },
    (nextStatus, message) => ({
      ok: false,
      status: nextStatus,
      message,
    }),
  );
}


export async function importSessionHistoryAtomically(
  payload: AtomicSessionHistoryImportPayload,
): Promise<AtomicSessionHistoryImportResult> {
  return safeDatabaseOperation(
    () => {
      const currentStatus = getSqliteStatus();
      if (
        !currentStatus.ready ||
        currentStatus.phase !== 'active' ||
        isDatabaseWriteBlockedByHeartbeat()
      ) {
        return {
          ok: false,
          status: currentStatus,
          message:
            currentStatus.message ??
            'SQLite no está activo. No se puede importar el histórico de forma segura.',
          importedSessionCount: 0,
          createdTaskCount: 0,
        };
      }

      assertDatabaseWritesAllowed();
      const db = requireDatabase();
      const sessionTable =
        payload.module === 'comite' ? 'comite_session_records' : 'paritaria_session_records';

      try {
        const result = db.transaction((): AtomicSessionHistoryImportResult => {
        const parseObject = (value: string): Record<string, unknown> => {
          try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
          } catch {
            return {};
          }
        };
        const importKeyFrom = (value: unknown): string | null => {
          if (typeof value !== 'string') return null;
          return value.match(/ImportKey:([^\s]+)/)?.[1] ?? null;
        };
        const recordMeta = (value: string) => {
          const parsed = parseObject(value);
          const now = new Date().toISOString();
          return {
            createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : now,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : now,
            deletedAt: typeof parsed.deletedAt === 'string' ? parsed.deletedAt : null,
          };
        };

        // Decidir qué sesiones se insertarán a partir del estado REAL de SQLite,
        // dentro de la misma transacción que las tareas. La UI puede tener un
        // histórico parcial u obsoleto, por lo que su filtro no es autoritativo.
        const existingSessionImportKeys = new Set<string>();
        const existingSessionCodeDates = new Set<string>();
        const sessionRows = db.prepare(
          `SELECT value_json FROM ${sessionTable} WHERE deleted_at IS NULL`,
        ).all() as Array<{ value_json?: unknown }>;
        for (const row of sessionRows) {
          if (typeof row.value_json !== 'string') continue;
          const parsed = parseObject(row.value_json);
          const importKey = importKeyFrom(parsed.notes);
          if (importKey) existingSessionImportKeys.add(importKey);
          const code = typeof parsed.code === 'string' ? parsed.code.trim().toLowerCase() : '';
          const date = typeof parsed.date === 'string' ? parsed.date : '';
          if (code && date) existingSessionCodeDates.add(`${code}\u0000${date}`);
        }

        const importableSessions: Array<{
          session: AtomicSessionHistoryImportSession;
          parsed: Record<string, unknown>;
        }> = [];
        const neededTaskExternalKeys = new Set<string>();
        for (const session of payload.sessions) {
          const parsed = parseObject(session.value);
          const code = typeof parsed.code === 'string' ? parsed.code.trim().toLowerCase() : '';
          const date = typeof parsed.date === 'string' ? parsed.date : '';
          const codeDate = `${code}\u0000${date}`;
          if (
            existingSessionImportKeys.has(session.externalKey) ||
            (code && date && existingSessionCodeDates.has(codeDate))
          ) {
            continue;
          }

          // Reservar aquí también las claves del propio lote para que dos
          // sesiones duplicadas no puedan dejar puntos asociados a la descartada.
          existingSessionImportKeys.add(session.externalKey);
          if (code && date) existingSessionCodeDates.add(codeDate);
          importableSessions.push({ session, parsed });
          for (const key of session.taskExternalKeys) neededTaskExternalKeys.add(key);
        }

        const taskIdsByExternalKey = new Map<string, string>();
        let createdTaskCount = 0;
        if (importableSessions.length > 0) {
          const existingTaskRows = db.prepare(
            'SELECT id, value_json FROM task_records WHERE deleted_at IS NULL',
          ).all() as Array<{ id?: unknown; value_json?: unknown }>;
          for (const row of existingTaskRows) {
            if (typeof row.id !== 'string' || typeof row.value_json !== 'string') continue;
            const parsed = parseObject(row.value_json);
            const key = importKeyFrom(parsed.observaciones);
            if (key && neededTaskExternalKeys.has(key)) taskIdsByExternalKey.set(key, row.id);
          }

          for (const task of payload.tasks) {
            // Una tarea solo puede crearse si la referencia una sesión que
            // realmente se incorporará. No persistir tareas de duplicados.
            if (!neededTaskExternalKeys.has(task.externalKey)) continue;
            if (taskIdsByExternalKey.has(task.externalKey)) continue;
            const duplicateId = db.prepare('SELECT id FROM task_records WHERE id = ?').get(task.id) as { id?: unknown } | undefined;
            if (duplicateId) {
              throw new Error('Una tarea histórica generada ya existe con el mismo identificador. Reintenta la importación.');
            }
            const meta = recordMeta(task.value);
            const inserted = db.prepare(
              `INSERT INTO task_records (id, value_json, created_at, updated_at, deleted_at)
               VALUES (?, ?, ?, ?, ?)`,
            ).run(task.id, task.value, meta.createdAt, meta.updatedAt, meta.deletedAt);
            if (inserted.changes !== 1) throw new Error('No se ha podido crear un punto histórico.');
            taskIdsByExternalKey.set(task.externalKey, task.id);
            createdTaskCount += 1;
          }
        }

        let importedSessionCount = 0;
        for (const { session, parsed } of importableSessions) {
          const taskIds = session.taskExternalKeys.flatMap((externalKey) => {
            const id = taskIdsByExternalKey.get(externalKey);
            return id ? [id] : [];
          });
          if (taskIds.length !== session.taskExternalKeys.length) {
            throw new Error('No se han podido resolver todos los puntos de una sesión histórica. No se ha importado ningún cambio.');
          }
          const finalValue = JSON.stringify({
            ...parsed,
            items: taskIds,
            treatedTaskIds: taskIds,
            untreatedTaskIds: [],
          });
          const meta = recordMeta(finalValue);
          const duplicateId = db.prepare(`SELECT id FROM ${sessionTable} WHERE id = ?`).get(session.id) as { id?: unknown } | undefined;
          if (duplicateId) throw new Error('Una sesión histórica generada ya existe con el mismo identificador. Reintenta la importación.');
          const inserted = db.prepare(
            `INSERT INTO ${sessionTable} (id, value_json, created_at, updated_at, deleted_at)
             VALUES (?, ?, ?, ?, ?)`,
          ).run(session.id, finalValue, meta.createdAt, meta.updatedAt, meta.deletedAt);
          if (inserted.changes !== 1) throw new Error('No se ha podido crear una sesión histórica.');
          importedSessionCount += 1;
        }

        updateRefreshMetadata(db, new Date().toISOString());
        return {
          ok: true,
          status: currentStatus,
          message: 'Histórico de sesiones y puntos importado de forma atómica.',
          importedSessionCount,
          createdTaskCount,
        };
      })();

        if (result.ok) enqueueLocalBackup(`import:${payload.module}_session_history`);
        return result;
      } catch (error) {
        return {
          ok: false,
          status: getSqliteStatus(),
          message: error instanceof Error ? error.message : 'No se ha podido importar el histórico de sesiones.',
          importedSessionCount: 0,
          createdTaskCount: 0,
        };
      }
    },
    (nextStatus, message) => ({
      ok: false,
      status: nextStatus,
      message,
      importedSessionCount: 0,
      createdTaskCount: 0,
    }),
  );
}


export async function closeCoordinationWorkflowAtomically(
  payload: AtomicCoordinationWorkflowPayload,
): Promise<AtomicCoordinationWorkflowResult> {
  return safeDatabaseOperation(
    () => {
      const currentStatus = getSqliteStatus();
      if (!currentStatus.ready || currentStatus.phase !== 'active' || isDatabaseWriteBlockedByHeartbeat()) {
        return {
          ok: false,
          status: currentStatus,
          message: currentStatus.message ?? 'SQLite no está activo. No se puede cerrar Coordinación de forma segura.',
        };
      }

      assertDatabaseWritesAllowed();
      const db = requireDatabase();
      const result = db.transaction((): AtomicCoordinationWorkflowResult => {
        const readPersistedUpdatedAt = (key: string): string | null => {
          const row = db.prepare('SELECT updated_at FROM persisted_records WHERE key = ?').get(key) as { updated_at?: unknown } | undefined;
          return typeof row?.updated_at === 'string' ? row.updated_at : null;
        };
        const readTaskUpdatedAt = (id: string): string | null => {
          const row = db.prepare('SELECT updated_at FROM task_records WHERE id = ? AND deleted_at IS NULL').get(id) as { updated_at?: unknown } | undefined;
          return typeof row?.updated_at === 'string' ? row.updated_at : null;
        };

        if (readPersistedUpdatedAt(payload.meeting.key) !== payload.meeting.expectedUpdatedAt) {
          return { ok: false, status: currentStatus, message: 'La reunión ha sido modificada por otro usuario. Recarga antes de cerrarla.' };
        }
        if (readPersistedUpdatedAt(payload.index.key) !== payload.index.expectedUpdatedAt) {
          return { ok: false, status: currentStatus, message: 'Coordinación ha sido modificada por otro usuario. Recarga antes de cerrar la reunión.' };
        }
        for (const task of payload.tasks) {
          if (readTaskUpdatedAt(task.id) !== task.expectedUpdatedAt) {
            return { ok: false, status: currentStatus, message: 'Una de las tareas seleccionadas ha sido modificada por otro usuario. Recarga antes de cerrar la reunión.' };
          }
        }

        const now = new Date().toISOString();
        const updatePersisted = (record: AtomicCoordinationWorkflowRecord): void => {
          const update = db.prepare(
            `UPDATE persisted_records
             SET value_json = ?, source = 'sqlite-primary', updated_at = ?
             WHERE key = ? AND updated_at = ?`,
          ).run(record.value, now, record.key, record.expectedUpdatedAt);
          if (update.changes !== 1) throw new Error('Conflicto de concurrencia durante el cierre de Coordinación.');
        };
        const updateTask = (record: AtomicSessionWorkflowRecord): void => {
          let parsed: Record<string, unknown> = {};
          try {
            const candidate = JSON.parse(record.value);
            if (candidate && typeof candidate === 'object') parsed = candidate as Record<string, unknown>;
          } catch {
            // The renderer/store has already validated the task record shape.
          }
          const updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : now;
          const deletedAt = typeof parsed.deletedAt === 'string' ? parsed.deletedAt : null;
          const update = db.prepare(
            `UPDATE task_records
             SET value_json = ?, updated_at = ?, deleted_at = ?
             WHERE id = ? AND updated_at = ?`,
          ).run(record.value, updatedAt, deletedAt, record.id, record.expectedUpdatedAt);
          if (update.changes !== 1) throw new Error('Conflicto de concurrencia durante el cierre de tareas de Coordinación.');
        };

        updatePersisted(payload.meeting);
        updatePersisted(payload.index);
        for (const task of payload.tasks) updateTask(task);
        updateRefreshMetadata(db, now);
        return {
          ok: true,
          status: currentStatus,
          message: 'Reunión y tareas cerradas de forma atómica.',
          meetingUpdatedAt: now,
          indexUpdatedAt: now,
        };
      })();

      if (result.ok) enqueueLocalBackup('close:coordinacion_workflow');
      return result;
    },
    (nextStatus, message) => ({ ok: false, status: nextStatus, message }),
  );
}


export async function createCoordinationTaskAtomically(
  payload: AtomicCoordinationTaskCreationPayload,
): Promise<AtomicCoordinationTaskCreationResult> {
  return safeDatabaseOperation(
    () => {
      const currentStatus = getSqliteStatus();
      if (!currentStatus.ready || currentStatus.phase !== 'active' || isDatabaseWriteBlockedByHeartbeat()) {
        return {
          ok: false,
          status: currentStatus,
          message: currentStatus.message ?? 'SQLite no está activo. No se puede crear la tarea desde Coordinación de forma segura.',
        };
      }

      assertDatabaseWritesAllowed();
      const db = requireDatabase();
      const result = db.transaction((): AtomicCoordinationTaskCreationResult => {
        const readPersistedUpdatedAt = (key: string): string | null => {
          const row = db.prepare('SELECT updated_at FROM persisted_records WHERE key = ?').get(key) as { updated_at?: unknown } | undefined;
          return typeof row?.updated_at === 'string' ? row.updated_at : null;
        };
        if (readPersistedUpdatedAt(payload.meeting.key) !== payload.meeting.expectedUpdatedAt) {
          return { ok: false, status: currentStatus, message: 'La reunión ha sido modificada por otro usuario. Recarga antes de crear la tarea.' };
        }
        if (readPersistedUpdatedAt(payload.index.key) !== payload.index.expectedUpdatedAt) {
          return { ok: false, status: currentStatus, message: 'Coordinación ha sido modificada por otro usuario. Recarga antes de crear la tarea.' };
        }
        const existingTask = db.prepare('SELECT id FROM task_records WHERE id = ?').get(payload.task.id);
        if (existingTask) {
          return { ok: false, status: currentStatus, message: 'La tarea ya existe. Recarga antes de volver a intentarlo.' };
        }

        const now = new Date().toISOString();
        const updatePersisted = (record: AtomicCoordinationWorkflowRecord): void => {
          const update = db.prepare(
            `UPDATE persisted_records
             SET value_json = ?, source = 'sqlite-primary', updated_at = ?
             WHERE key = ? AND updated_at = ?`,
          ).run(record.value, now, record.key, record.expectedUpdatedAt);
          if (update.changes !== 1) throw new Error('Conflicto de concurrencia al vincular la nueva tarea con Coordinación.');
        };

        let parsed: Record<string, unknown> = {};
        try {
          const candidate = JSON.parse(payload.task.value);
          if (candidate && typeof candidate === 'object') parsed = candidate as Record<string, unknown>;
        } catch {
          // El renderer ya ha validado la estructura funcional de la tarea.
        }
        const createdAt = typeof parsed.createdAt === 'string' ? parsed.createdAt : now;
        const updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : now;
        const deletedAt = typeof parsed.deletedAt === 'string' ? parsed.deletedAt : null;

        updatePersisted(payload.meeting);
        updatePersisted(payload.index);
        const insert = db.prepare(
          `INSERT INTO task_records (id, value_json, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(payload.task.id, payload.task.value, createdAt, updatedAt, deletedAt);
        if (insert.changes !== 1) throw new Error('No se ha podido crear la tarea vinculada a Coordinación.');

        updateRefreshMetadata(db, now);
        return {
          ok: true,
          status: currentStatus,
          message: 'Tarea creada y vinculada a Coordinación de forma atómica.',
          meetingUpdatedAt: now,
          indexUpdatedAt: now,
        };
      })();

      if (result.ok) enqueueLocalBackup('create:coordinacion_task_workflow');
      return result;
    },
    (nextStatus, message) => ({ ok: false, status: nextStatus, message }),
  );
}

const taskModule = createTaskRepository({
  safeDatabaseOperation,
  getSqliteStatus,
  requireDatabase,
  readPersistedRecordByKey,
  isJsonObjectWithStringId,
  isCountRow,
  isUpdatedAtRow,
  updateRefreshMetadata,
  enqueueLocalBackup,
  assertDatabaseWritesAllowed,
  isDatabaseWriteBlockedByHeartbeat,
  findForeignTaskEditingLock: (db, taskId) => findForeignTaskEditingLock(db, taskId, ownerId),
});
const { loadTaskRecordsSnapshot, saveTaskRecordIfUnchanged } = taskModule;
export { loadTaskRecordsSnapshot, saveTaskRecordIfUnchanged };

const employeeModule = createEmployeeRepository({
  safeDatabaseOperation,
  getSqliteStatus,
  requireDatabase,
  readPersistedRecordByKey,
  isCountRow,
  updateRefreshMetadata,
  enqueueLocalBackup,
  assertDatabaseWritesAllowed,
  isDatabaseWriteBlockedByHeartbeat,
});
const {
  loadEmployeeRecordsSnapshot,
  saveEmployeeRecordIfUnchanged,
  saveEmployeeRecordsIfUnchanged,
} = employeeModule;
export {
  loadEmployeeRecordsSnapshot,
  saveEmployeeRecordIfUnchanged,
  saveEmployeeRecordsIfUnchanged,
};

const sorteosModule = createSorteosRepository({
  safeDatabaseOperation,
  getSqliteStatus,
  requireDatabase,
  readPersistedRecordByKey,
  isJsonObjectWithStringId,
  isCountRow,
  updateRefreshMetadata,
  enqueueLocalBackup,
  assertDatabaseWritesAllowed,
  isDatabaseWriteBlockedByHeartbeat,
});
const { loadSorteosRecordsSnapshot, saveSorteosSnapshotIfUnchanged } = sorteosModule;
export { loadSorteosRecordsSnapshot, saveSorteosSnapshotIfUnchanged };

const vinculogramaModule = createVinculogramaRepository(createJsonModuleRepository);
const { loadVinculogramaRecordsSnapshot, saveVinculogramaRecordIfUnchanged } = vinculogramaModule;
export { loadVinculogramaRecordsSnapshot, saveVinculogramaRecordIfUnchanged };

const licenciaSinSueldoModule = createLicenciaSinSueldoRepository(createJsonModuleRepository);
const { loadLicenciaSinSueldoRecordsSnapshot, saveLicenciaSinSueldoRecordIfUnchanged } =
  licenciaSinSueldoModule;
export { loadLicenciaSinSueldoRecordsSnapshot, saveLicenciaSinSueldoRecordIfUnchanged };

const criteriosRrllModule = createCriteriosRrllRepository(createJsonModuleRepository);
const {
  loadCriteriosRrllRecordsSnapshot,
  saveCriteriosRrllRecordIfUnchanged,
  saveCriteriosRrllRecordsIfUnchanged,
} = criteriosRrllModule;
export {
  loadCriteriosRrllRecordsSnapshot,
  saveCriteriosRrllRecordIfUnchanged,
  saveCriteriosRrllRecordsIfUnchanged,
};

const actaTypesModule = createActaTypesRepository(createJsonModuleRepository);
const {
  loadActaTypeRecordsSnapshot,
  saveActaTypeRecordIfUnchanged,
  saveActaTypeRecordsIfUnchanged,
} = actaTypesModule;
export {
  loadActaTypeRecordsSnapshot,
  saveActaTypeRecordIfUnchanged,
  saveActaTypeRecordsIfUnchanged,
};

const ticketRestauranteCalendarsModule = createTicketRestauranteCalendarsRepository(
  createJsonModuleRepository,
);
const {
  loadTicketRestauranteCalendarRecordsSnapshot,
  saveTicketRestauranteCalendarRecordIfUnchanged,
  saveTicketRestauranteCalendarRecordsIfUnchanged,
} = ticketRestauranteCalendarsModule;
export {
  loadTicketRestauranteCalendarRecordsSnapshot,
  saveTicketRestauranteCalendarRecordIfUnchanged,
  saveTicketRestauranteCalendarRecordsIfUnchanged,
};

const ticketRestaurantePeopleModule = createTicketRestaurantePeopleRepository(
  createJsonModuleRepository,
);
const {
  loadTicketRestaurantePersonRecordsSnapshot,
  saveTicketRestaurantePersonRecordIfUnchanged,
  saveTicketRestaurantePersonRecordsIfUnchanged,
} = ticketRestaurantePeopleModule;
export {
  loadTicketRestaurantePersonRecordsSnapshot,
  saveTicketRestaurantePersonRecordIfUnchanged,
  saveTicketRestaurantePersonRecordsIfUnchanged,
};

const ticketRestauranteAbsencesModule = createTicketRestauranteAbsencesRepository(
  createJsonModuleRepository,
);
const {
  loadTicketRestauranteAbsenceRecordsSnapshot,
  saveTicketRestauranteAbsenceRecordIfUnchanged,
  saveTicketRestauranteAbsenceRecordsIfUnchanged,
} = ticketRestauranteAbsencesModule;
export {
  loadTicketRestauranteAbsenceRecordsSnapshot,
  saveTicketRestauranteAbsenceRecordIfUnchanged,
  saveTicketRestauranteAbsenceRecordsIfUnchanged,
};

const ticketRestauranteConfigModule = createTicketRestauranteConfigRepository(
  createJsonModuleRepository,
);
const { loadTicketRestauranteConfigRecordsSnapshot, saveTicketRestauranteConfigRecordIfUnchanged } =
  ticketRestauranteConfigModule;
export { loadTicketRestauranteConfigRecordsSnapshot, saveTicketRestauranteConfigRecordIfUnchanged };

const ticketRestauranteManutencionesModule = createTicketRestauranteManutencionesRepository(
  createJsonModuleRepository,
);
const {
  loadTicketRestauranteManutencionRecordsSnapshot,
  saveTicketRestauranteManutencionRecordIfUnchanged,
  saveTicketRestauranteManutencionRecordsIfUnchanged,
} = ticketRestauranteManutencionesModule;
export {
  loadTicketRestauranteManutencionRecordsSnapshot,
  saveTicketRestauranteManutencionRecordIfUnchanged,
  saveTicketRestauranteManutencionRecordsIfUnchanged,
};

const especialesRecipientModule = createEspecialesRecipientRepository(createJsonModuleRepository);
const { loadEspecialesRecipientRecordsSnapshot, saveEspecialesRecipientRecordIfUnchanged } =
  especialesRecipientModule;
export { loadEspecialesRecipientRecordsSnapshot, saveEspecialesRecipientRecordIfUnchanged };

const teletrabajoPuestosModule = createTeletrabajoPuestosRepository(createJsonModuleRepository);
const { loadTeletrabajoPuestoRecordsSnapshot, saveTeletrabajoPuestoRecordIfUnchanged } =
  teletrabajoPuestosModule;
export { loadTeletrabajoPuestoRecordsSnapshot, saveTeletrabajoPuestoRecordIfUnchanged };

const teletrabajoGruposCoberturaModule = createTeletrabajoGruposCoberturaRepository(
  createJsonModuleRepository,
);
const {
  loadTeletrabajoGrupoCoberturaRecordsSnapshot,
  saveTeletrabajoGrupoCoberturaRecordIfUnchanged,
} = teletrabajoGruposCoberturaModule;
export {
  loadTeletrabajoGrupoCoberturaRecordsSnapshot,
  saveTeletrabajoGrupoCoberturaRecordIfUnchanged,
};

const jobPositionTranslationsModule = createJobPositionTranslationsRepository(
  createJsonModuleRepository,
);
const { loadJobPositionTranslationRecordsSnapshot, saveJobPositionTranslationRecordIfUnchanged } =
  jobPositionTranslationsModule;
export { loadJobPositionTranslationRecordsSnapshot, saveJobPositionTranslationRecordIfUnchanged };

const loteriaModule = createLoteriaRepository({
  safeDatabaseOperation,
  getSqliteStatus,
  requireDatabase,
  updateRefreshMetadata,
  enqueueLocalBackup,
  assertDatabaseWritesAllowed,
  isDatabaseWriteBlockedByHeartbeat,
});
const { loadSnapshot: loadLoteriaRecordsSnapshot, saveSnapshotIfUnchanged: saveLoteriaSnapshotIfUnchanged } = loteriaModule;
export { loadLoteriaRecordsSnapshot, saveLoteriaSnapshotIfUnchanged };

const presupuestosModule = createPresupuestosRepository({
  createJsonModuleRepository,
  getSqliteStatus: () => getSqliteStatus(),
  isDatabaseWriteBlockedByHeartbeat,
  assertDatabaseWritesAllowed,
  requireDatabase,
  updateRefreshMetadata,
  enqueueLocalBackup,
  safeDatabaseOperation,
});
const { loadPresupuestosRecordsSnapshot, savePresupuestosSnapshotIfUnchanged } = presupuestosModule;
export { loadPresupuestosRecordsSnapshot, savePresupuestosSnapshotIfUnchanged };

const configuracionModule = createConfiguracionRepository({
  safeDatabaseOperation,
  getSqliteStatus,
  requireDatabase,
  isUpdatedAtRow,
  updateRefreshMetadata,
  enqueueLocalBackup,
  assertDatabaseWritesAllowed,
  isDatabaseWriteBlockedByHeartbeat,
});
const { loadConfiguracionSnapshot, saveConfiguracionIfUnchanged } = configuracionModule;
export { loadConfiguracionSnapshot, saveConfiguracionIfUnchanged };

export async function getSqliteSyncTokensSnapshot(): Promise<PersistedRecordsTokenSnapshot> {
  return getPersistedRecordsTokenSnapshot();
}

function getRecordLockService(): RecordLockService {
  return createRecordLockService({
    getSqliteStatus,
    requireDatabase,
    withDatabaseOperationLock,
    getOwnerId: () => ownerId,
    getDatabasePath: () => getSqliteStatus().path,
  });
}

export async function acquireRecordLock(payload: RecordLockPayload): Promise<RecordLockResult> {
  return getRecordLockService().acquireRecordLock(payload);
}

export async function heartbeatRecordLock(payload: RecordLockPayload): Promise<RecordLockResult> {
  return getRecordLockService().heartbeatRecordLock(payload);
}

export async function releaseRecordLock(payload: RecordLockPayload): Promise<RecordLockResult> {
  return getRecordLockService().releaseRecordLock(payload);
}

export async function getRecordLock(payload: RecordLockPayload): Promise<RecordLockResult> {
  return getRecordLockService().getRecordLock(payload);
}

export async function listOtherTaskLocks() {
  return getRecordLockService().listOtherLocks('tareas');
}

export async function changeSqliteDirectory(directoryPath: string, confirmedTestSelection = false): Promise<DatabaseStatus> {
  const previousStatus = getSqliteStatus();
  const previousDatabasePath = database ? previousStatus.path : null;
  const normalizedDirectoryPath = path.resolve(directoryPath);
  const nextDatabasePath = getDatabasePathForDirectory(normalizedDirectoryPath);
  const bindSelectedTestDirectory = confirmedTestSelection === true && getTraccionEnvironment() === 'test';

  if (previousStatus.ready && previousStatus.path === nextDatabasePath) {
    return previousStatus;
  }

  try {
    if (database) {
      await withDatabaseOperationLock(previousStatus.path, async () => {
        await backupExistingDatabase(previousStatus.path);
      });
    }

    await closeDatabaseAndReleaseLock();

    try {
      const nextStatus = await activateDatabase(
        normalizedDirectoryPath,
        false,
        getTraccionEnvironment() === 'test' ? null : previousDatabasePath,
        bindSelectedTestDirectory,
      );
      if (!bindSelectedTestDirectory) await writeDatabasePreferences({
        ...(await readDatabasePreferences()),
        customDirectoryPath: normalizedDirectoryPath,
        expectedDatabaseUuid: nextStatus.databaseUuid ?? null,
      });
      return nextStatus;
    } catch (changeError) {
      if (previousStatus.ready) {
        try {
          const restoredDirectory = path.dirname(previousStatus.path);
          const restoredStatus = await activateDatabase(
            restoredDirectory,
            previousStatus.isDefaultPath,
            null,
          );
          status = { ...restoredStatus, message: errorMessage(changeError) };
          return status;
        } catch {
          status = {
            ...previousStatus,
            ready: false,
            phase: 'fallback',
            message: errorMessage(changeError),
          };
          return status;
        }
      }

      throw changeError;
    }
  } catch (error) {
    status = { ...previousStatus, message: errorMessage(error) };
    return status;
  }
}

export async function resetSqliteDirectory(): Promise<DatabaseStatus> {
  const previousStatus = getSqliteStatus();
  const defaultDirectory = getDefaultDatabaseDirectory();
  const fallbackPath = getDatabasePathForDirectory(defaultDirectory);

  try {
    if (database) {
      await withDatabaseOperationLock(previousStatus.path, async () => {
        await backupExistingDatabase(previousStatus.path);
      });
    }

    await closeDatabaseAndReleaseLock();
    await writeDatabasePreferences({
      ...(await readDatabasePreferences()),
      customDirectoryPath: null,
    });

    status = {
      ready: false,
      engine: 'better-sqlite3',
      phase: 'fallback',
      path: fallbackPath,
      schemaVersion: 0,
      isDefaultPath: true,
      lockPath: getLockPath(fallbackPath),
      message:
        'Se ha quitado la ruta de base de datos compartida. TrAcción queda en modo consulta hasta seleccionar en Ajustes la carpeta que contiene traccion.sqlite.',
    };
    return status;
  } catch (error) {
    // Si no se ha podido completar el cambio, intentar recuperar la base compartida
    // previa para no dejar la sesión en un estado peor.
    try {
      if (previousStatus.ready && !previousStatus.isDefaultPath) {
        const restoredStatus = await activateDatabase(
          path.dirname(previousStatus.path),
          false,
          null,
        );
        status = { ...restoredStatus, message: errorMessage(error) };
        return status;
      }
    } catch {
      // Mantener el estado de error existente.
    }
    status = { ...previousStatus, ready: false, phase: 'fallback', message: errorMessage(error) };
    return status;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'No se ha podido cambiar la ruta SQLite.';
}

export interface ShutdownPerformanceMetrics {
  engineExitedUncleanly?: boolean;
  engineExitSafeForRestart?: boolean;
  shutdownBackupWarnings?: ('daily' | 'secondary')[];
  shutdownBackupFailure?: string;
  shutdownHandleCloseFailure?: string;
  totalMs: number;
  vacuumMs: number;
  shutdownBackupMs: number;
  closeDatabaseMs: number;
  shutdownBackupPrepareMs: number;
  shutdownBackupJsonMs: number;
  shutdownBackupLocalSqliteMs: number;
  shutdownBackupSharedSqliteMs: number;
  shutdownBackupDailySqliteMs: number;
}

export async function closeSqlitePersistence(): Promise<ShutdownPerformanceMetrics> {
  const totalStartedAt = Date.now();

  // El VACUUM programado no forma parte del camino crítico de cierre.
  // El mantenimiento sigue disponible manualmente desde Ajustes.
  const vacuumMs = 0;

  const backupStartedAt = Date.now();
  // A failed backup is not an uncertain write. The service waits for its
  // queue and all snapshot publications before returning or rejecting.
  let shutdownBackupFailure: string | undefined;
  const shutdownBackup = await getLocalBackupService().createShutdownLocalBackup({ finalClose: true }).catch((error: unknown) => {
    shutdownBackupFailure = errorMessage(error);
    console.warn('Copia de cierre pendiente; se continuará con el cierre SQLite.', error);
    return { totalMs: 0, prepareMs: 0, jsonMs: 0, localSqliteMs: 0, sharedSqliteMs: 0, dailySqliteMs: 0, incompleteDestinations: undefined };
  });
  const shutdownBackupMs = Date.now() - backupStartedAt;

  const closeStartedAt = Date.now();
  let shutdownHandleCloseFailure: string | undefined;
  try {
    await closeDatabaseAndReleaseLock();
  } catch (error) {
    // Only the isolated owner may exit after a settled close failure.
    // The dispatcher is exclusive and all backup work above has settled.
    // Never use this path for directory changes, restore or normal recovery.
    if (!process.parentPort) throw error;
    shutdownHandleCloseFailure = errorMessage(error);
    console.warn('Cierre del handle SQLite fallido; salida controlada del propietario.', error);
  }
  const closeDatabaseMs = Date.now() - closeStartedAt;

  return {
    totalMs: Date.now() - totalStartedAt,
    vacuumMs,
    shutdownBackupMs,
    closeDatabaseMs,
    shutdownBackupPrepareMs: shutdownBackup.prepareMs,
    shutdownBackupJsonMs: shutdownBackup.jsonMs,
    shutdownBackupLocalSqliteMs: shutdownBackup.localSqliteMs,
    shutdownBackupSharedSqliteMs: shutdownBackup.sharedSqliteMs,
    shutdownBackupDailySqliteMs: shutdownBackup.dailySqliteMs,
    ...(shutdownBackup.incompleteDestinations?.length ? { shutdownBackupWarnings: shutdownBackup.incompleteDestinations } : {}),
    ...(shutdownBackupFailure ? { shutdownBackupFailure } : {}),
    ...(shutdownHandleCloseFailure ? { shutdownHandleCloseFailure } : {}),
  };
}
