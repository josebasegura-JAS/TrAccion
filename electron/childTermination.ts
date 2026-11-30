import type { ChildProcess } from 'node:child_process';

export class ChildTerminationUncertain extends Error {
  constructor(message: string, readonly closed: Promise<void>) { super(message); }
}

// Preserve input files until the helper actually closes, even if kill fails.
export function terminateTimedOutChild(child: ChildProcess, message: string): ChildTerminationUncertain {
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  try { child.kill(); } catch { /* do not terminate Outlook itself */ }
  return new ChildTerminationUncertain(message, closed);
}

export async function cleanupAfterChild(error: unknown, cleanup: () => Promise<void>): Promise<void> {
  if (error instanceof ChildTerminationUncertain) {
    void error.closed.then(cleanup).catch(err => console.warn('No se pudieron eliminar archivos temporales de Outlook.', err));
    return;
  }
  await cleanup();
}
