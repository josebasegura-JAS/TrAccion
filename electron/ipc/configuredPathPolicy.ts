import path from 'node:path';
import { enqueueSqliteIpc } from '../sqliteIpcQueue.js';
import { loadConfiguracionSnapshot } from '../sqlitePersistenceFacade.js';

function normalized(value: string): string {
  const result = path.normalize(value.trim());
  return process.platform === 'win32' ? result.toLowerCase() : result;
}
export function matchesConfiguredPath(requested: unknown, allowed: unknown[]): boolean {
  return typeof requested === 'string' && path.isAbsolute(requested) &&
    allowed.some(value => typeof value === 'string' && path.isAbsolute(value.trim()) && normalized(value) === normalized(requested));
}
export async function readSharedPathSettings(): Promise<Record<string, unknown>> {
  const snapshot = await enqueueSqliteIpc('configuracion:load', () => loadConfiguracionSnapshot());
  if (!snapshot.status.ready || snapshot.status.phase !== 'active') throw new Error('No se puede verificar la configuración compartida.');
  const value: unknown = JSON.parse(snapshot.value ?? '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Configuración compartida inválida.');
  return value as Record<string, unknown>;
}
export async function assertConfiguredTemplate(requested: string, keys: string[]): Promise<void> {
  const settings = await readSharedPathSettings();
  if (!matchesConfiguredPath(requested, keys.map(key => settings[key]))) throw new Error('La plantilla no coincide con la configuración compartida. Guarda primero la ruta en Ajustes.');
}
export function schoolHelpDirectory(settings: Record<string, unknown>, year = new Date().getFullYear()): string {
  const value = typeof settings.rutaAyudaEscolar === 'string' ? settings.rutaAyudaEscolar.trim() : '';
  const root = 'G:\\Capital Humano\\Relaciones Laborales\\RRLL\\Jefatura RRLL\\Ayuda Escolar\\';
  const canonical = /^G:\\Capital Humano\\Relaciones Laborales\\RRLL\\Jefatura RRLL\\Ayuda Escolar\\\d{4}\\Documentación$/i;
  return !value || canonical.test(value) ? root + year + '\\Documentación' : value;
}
