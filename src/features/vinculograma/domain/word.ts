import { replaceDocxTextMarkers } from '../../../shared/export/docxTextMarkers';
import type { Employee } from '../../plantilla/domain/employee';
import {
  VINCULOGRAMA_TEMPLATE_UNAVAILABLE_MESSAGE,
  validateConfiguredVinculogramaTemplatePath,
} from '../../configuracion/domain/teletrabajoTemplate';
import { unzipDocx, zipDocx, type ZipEntry } from '../../teletrabajo/domain/zip';

const WORD_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const VINCULOGRAMA_MARKER_MAP = [
  ['«Nombre_Completo»', 'nombreCompleto'],
  ['«DNI»', 'dni'],
  ['«D/M/A»', 'currentDateNumeric'],
  ['D/M/A', 'currentDateNumeric'],
] as const;

export interface VinculogramaWordResult {
  fileName: string;
  blob: Blob;
  detectedMarkers: string[];
}



function todayNumeric(now = new Date()): string {
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

function sanitizeFilePart(value: string, fallback: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '') || fallback
  );
}




async function readTemplateFromConfiguredPath(path: string): Promise<ArrayBuffer> {
  const templatePath = validateConfiguredVinculogramaTemplatePath(path);

  const reader = window.traccion?.readVinculogramaTemplate ?? window.traccion?.readTeletrabajoTemplate;
  if (!reader) {
    throw new Error(VINCULOGRAMA_TEMPLATE_UNAVAILABLE_MESSAGE);
  }

  try {
    return await reader(templatePath);
  } catch {
    throw new Error(VINCULOGRAMA_TEMPLATE_UNAVAILABLE_MESSAGE);
  }
}

function buildFileName(employee: Employee): string {
  return `Solicitud_Vinculograma_${sanitizeFilePart(employee.nombreApellidos, employee.empleado || 'Empleado')}.docx`;
}

export async function generateVinculogramaSolicitudWord(
  employee: Employee,
  templatePath: string,
): Promise<VinculogramaWordResult> {
  const templateBuffer = await readTemplateFromConfiguredPath(templatePath);
  const entries = await unzipDocx(templateBuffer);
  const data: Record<string, string> = {
    nombreCompleto: employee.nombreApellidos.trim(),
    dni: (employee.dni || employee.nif).trim(),
    currentDateNumeric: todayNumeric(),
  };

  if (!data.nombreCompleto || !data.dni) {
    throw new Error('No se puede generar la solicitud. Faltan nombre completo o DNI en Plantilla.');
  }

  const replacements = new Map(
    VINCULOGRAMA_MARKER_MAP.map(([marker, key]) => [marker, String(data[key] ?? '')]),
  );
  const foundMarkers = new Set<string>();
  const outputEntries: ZipEntry[] = entries.map((entry) => {
    if (!/^word\/.*\.xml$/i.test(entry.name)) return entry;
    const xml = textDecoder.decode(entry.data);
    const updated = replaceDocxTextMarkers(xml, replacements, foundMarkers);
    return updated === xml ? entry : { ...entry, data: textEncoder.encode(updated) };
  });

  return {
    fileName: buildFileName(employee),
    blob: new Blob([zipDocx(outputEntries).buffer as ArrayBuffer], { type: WORD_MIME_TYPE }),
    detectedMarkers: [...foundMarkers].sort((left, right) => left.localeCompare(right)),
  };
}
