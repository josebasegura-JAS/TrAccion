import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION, readCurrentSchemaVersion } from './schemaMigrations';
import { openSqliteDatabase } from './sqliteConnection';

/**
 * Tests directos sobre openSqliteDatabase() — la orquestación real de
 * apertura de la base de datos (pragmas, protección contra downgrade,
 * migraciones), que hasta ahora no tenía tests propios (ver comentario en
 * schemaMigrations.test.ts). No importa 'electron', así que es testable con
 * Vitest normal igual que schemaMigrations.test.ts/maintenanceQueries.test.ts.
 */
describe('sqliteConnection — openSqliteDatabase', () => {
  let tempDir: string;
  let databasePath: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'traccion-sqlite-connection-test-'));
    databasePath = path.join(tempDir, 'traccion.sqlite');
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('abre sin errores un fichero de base de datos que todavía no existe (primer arranque en una máquina nueva)', () => {
    // Regresión: antes de que readCurrentSchemaVersion() tolerase la
    // ausencia de schema_migrations, esta llamada lanzaba "no such table:
    // schema_migrations" en el primer arranque de TrAccion en una máquina
    // sin traccion.sqlite previo, forzando el arranque en modo "sin SQLite
    // activo" (cambios solo en localStorage) desde el primer minuto.
    let db;
    expect(() => {
      db = openSqliteDatabase(databasePath, { busyTimeoutMs: 5_000 });
    }).not.toThrow();

    expect(readCurrentSchemaVersion(db!)).toBe(CURRENT_SCHEMA_VERSION);
    db!.close();
  });

  it('cierra el handle nativo si rechaza un esquema más reciente', () => {
    const original = openSqliteDatabase(databasePath, { busyTimeoutMs: 5_000 });
    try {
      original.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
        .run(CURRENT_SCHEMA_VERSION + 1, '2026-11-19T00:00:00.000Z');
    } finally {
      original.close();
    }

    const closeSpy = vi.spyOn(Database.prototype, 'close');
    try {
      expect(() => openSqliteDatabase(databasePath, { busyTimeoutMs: 5_000 }))
        .toThrow(/Actualiza TrAcción/);
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      closeSpy.mockRestore();
    }
  });

  it('reabre sin errores una base de datos ya existente y migrada', () => {
    const first = openSqliteDatabase(databasePath, { busyTimeoutMs: 5_000 });
    first.close();

    let reopened;
    expect(() => {
      reopened = openSqliteDatabase(databasePath, { busyTimeoutMs: 5_000 });
    }).not.toThrow();

    expect(readCurrentSchemaVersion(reopened!)).toBe(CURRENT_SCHEMA_VERSION);
    reopened!.close();
  });

  it('G2 does not create a missing active database', () => {
    expect(() => openSqliteDatabase(databasePath, { busyTimeoutMs: 5000, existingActiveDatabase: true })).toThrow();
    expect(existsSync(databasePath)).toBe(false);
  });
  it('G2 rejects an unmigrated existing database without migrating it', () => {
    const original = new Database(databasePath);
    original.close();
    expect(() => openSqliteDatabase(databasePath, { busyTimeoutMs: 5000, existingActiveDatabase: true })).toThrow(/esquema activo/);
    const check = new Database(databasePath, { readonly: true });
    try { expect(readCurrentSchemaVersion(check)).toBe(0); } finally { check.close(); }
  });
  it('G2 sets connection pragmas on an active database and does not change its schema', () => {
    const original = new Database(databasePath);
    original.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL); INSERT INTO schema_migrations VALUES (${CURRENT_SCHEMA_VERSION}, '2026-01-01');`);
    original.close();
    const db = openSqliteDatabase(databasePath, { busyTimeoutMs: 15000, existingActiveDatabase: true });
    try {
      expect(db.pragma('foreign_keys')).toEqual([{ foreign_keys: 1 }]);
      expect(db.pragma('synchronous')).toEqual([{ synchronous: 1 }]);
      expect(db.pragma('journal_mode')).toEqual([{ journal_mode: 'delete' }]);
      expect(db.pragma('busy_timeout')).toEqual([{ timeout: 15000 }]);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()).toEqual([{ name: 'schema_migrations' }]);
    } finally { db.close(); }
  });
});
