// @vitest-environment node
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveTestOutputDirectory, assertTestOutputDirectory } from './testOutputPaths.js';

describe('aislamiento físico de exportaciones PRUEBAS', () => {
  let root: string;
  let database: string;
  let external: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'traccion-output-'));
    database = path.join(root, 'test');
    external = path.join(root, 'prod');
    mkdirSync(database);
    mkdirSync(external);
    writeFileSync(path.join(external, 'sentinel.xlsx'), 'intacto');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const status = (directory: string) => ({ ready: true, phase: 'active', path: path.join(directory, 'traccion.sqlite'), isDefaultPath: false, environment: 'test' });
  it('solo crea subcarpetas bajo la base activa', async () => {
    const target = await resolveTestOutputDirectory(status(database), 'excel', 'manuales');
    expect(target).toBe(path.join(await import('node:fs/promises').then(fs => fs.realpath(database)), 'excel', 'manuales'));
    await expect(assertTestOutputDirectory(status(database), target, 'excel', 'manuales')).resolves.toBeUndefined();
    await expect(assertTestOutputDirectory(status(database), external, 'excel', 'manuales')).rejects.toThrow();
  });
  it('rechaza base inactiva, producción y segmentos de escape', async () => {
    await expect(resolveTestOutputDirectory({ ...status(database), ready: false }, 'excel')).rejects.toThrow();
    await expect(resolveTestOutputDirectory({ ...status(database), environment: 'production' }, 'excel')).rejects.toThrow();
    await expect(resolveTestOutputDirectory(status(database), '..')).rejects.toThrow();
    expect(existsSync(path.join(database, 'excel'))).toBe(false);
  });
  it('rechaza junction hacia producción sin tocar el centinela', async () => {
    symlinkSync(external, path.join(database, 'excel'), 'junction');
    await expect(resolveTestOutputDirectory(status(database), 'excel', 'manuales')).rejects.toThrow();
    expect(readFileSync(path.join(external, 'sentinel.xlsx'), 'utf8')).toBe('intacto');
    expect(existsSync(path.join(external, 'manuales'))).toBe(false);
  });
});
