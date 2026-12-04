// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ handle: vi.fn(), spawn: vi.fn() }));
vi.mock('electron', () => ({ ipcMain: { handle: mocks.handle }, BrowserWindow: {}, dialog: {} }));
vi.mock('node:child_process', () => ({ spawn: mocks.spawn }));
import { registerAyudaEscolarIpc } from './ipc/registerAyudaEscolarIpc.js';

const originalArgv = process.argv;
afterEach(() => {
  process.argv = originalArgv;
  vi.clearAllMocks();
});

describe('Ayuda escolar: aislamiento de Outlook en PRUEBAS', () => {
  it('rechaza lectura y archivado antes de invocar Outlook o PowerShell', async () => {
    process.argv = [...originalArgv.filter(arg => !arg.startsWith('--traccion-env')), '--traccion-env=test'];
    registerAyudaEscolarIpc();
    const handler = (channel: string) => {
      const match = mocks.handle.mock.calls.find(call => call[0] === channel);
      if (!match) throw new Error('Canal no registrado: ' + channel);
      return match[1] as (...args: unknown[]) => Promise<unknown>;
    };
    const buffer = new ArrayBuffer(8);
    await expect(handler('ayuda-escolar:inspect-message')({}, 'fixture.msg', buffer))
      .resolves.toMatchObject({ ok: false, message: expect.stringContaining('desactivado') });
    await expect(handler('ayuda-escolar:archive-message')({}, { fileName: 'fixture.msg', buffer, basePath: 'produccion', employeeName: 'Persona ficticia' }))
      .resolves.toMatchObject({ ok: false, message: expect.stringContaining('desactivado') });
    expect(mocks.spawn).not.toHaveBeenCalled();
  });
});
