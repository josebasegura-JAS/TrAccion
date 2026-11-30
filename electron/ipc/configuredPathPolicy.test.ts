import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('../sqlitePersistenceFacade.js', () => ({ loadConfiguracionSnapshot: mocks.load }));
vi.mock('../sqliteIpcQueue.js', () => ({ enqueueSqliteIpc: (_name: string, operation: () => unknown) => operation() }));
import { assertConfiguredTemplate, matchesConfiguredPath, schoolHelpDirectory } from './configuredPathPolicy.js';
import { assertDocxPath } from './ipcHelpers.js';

describe('G3 configured document paths', () => {
  const approved = path.resolve('approved.docx');
  it('accepts only matching absolute paths', () => {
    expect(matchesConfiguredPath(approved, [approved])).toBe(true);
    expect(matchesConfiguredPath('approved.docx', [approved])).toBe(false);
    expect(matchesConfiguredPath(path.resolve('other.docx'), [approved])).toBe(false);
    expect(matchesConfiguredPath(null, [approved])).toBe(false);
  });
  it('rejects invalid template inputs before opening', () => {
    for (const value of [null, 3, 'relative.docx', path.resolve('bad.exe')]) expect(() => assertDocxPath(value)).toThrow();
    expect(() => assertDocxPath(approved)).not.toThrow();
  });
  it('authorizes only the current persisted module template', async () => {
    mocks.load.mockResolvedValue({ status: { ready: true, phase: 'active' }, value: JSON.stringify({ route: approved }) });
    await expect(assertConfiguredTemplate(approved, ['route'])).resolves.toBeUndefined();
    await expect(assertConfiguredTemplate(approved, ['other'])).rejects.toThrow();
  });
  it('fails closed when the shared configuration is inactive', async () => {
    mocks.load.mockResolvedValue({ status: { ready: false, phase: 'locked' }, value: JSON.stringify({ route: approved }) });
    await expect(assertConfiguredTemplate(approved, ['route'])).rejects.toThrow('configuración compartida');
  });
  it('preserves custom school help destinations and rolls default year forward', () => {
    const old = schoolHelpDirectory({}, 2025);
    expect(schoolHelpDirectory({ rutaAyudaEscolar: old }, 2026)).toBe(schoolHelpDirectory({}, 2026));
    expect(schoolHelpDirectory({ rutaAyudaEscolar: approved })).toBe(approved);
  });
});
