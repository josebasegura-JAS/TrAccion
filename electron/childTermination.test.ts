import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { cleanupAfterChild, terminateTimedOutChild } from './childTermination.js';

describe('Outlook helper termination', () => {
  it('retains temporary inputs until close even if kill throws', async () => {
    const child = Object.assign(new EventEmitter(), { kill: vi.fn(() => { throw new Error('kill failed'); }) });
    const cleanup = vi.fn(async () => undefined);
    const error = terminateTimedOutChild(child as unknown as ChildProcess, 'Timeout');
    await cleanupAfterChild(error, cleanup);
    expect(cleanup).not.toHaveBeenCalled();
    child.emit('exit', 1);
    expect(cleanup).not.toHaveBeenCalled();
    child.emit('close', 1);
    await error.closed;
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
  it('cleans up immediately when no uncertain termination occurred', async () => {
    const cleanup = vi.fn(async () => undefined);
    await cleanupAfterChild(undefined, cleanup);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
