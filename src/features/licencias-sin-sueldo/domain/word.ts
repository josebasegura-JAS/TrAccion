import { replaceDocxTextMarkers } from '../../../shared/export/docxTextMarkers';
import { toLocalIsoDate as todayIso } from '../../../utils/dateOnly';
import type { Employee } from '../../plantilla/domain/employee';
import {
  normalizeJobPosition,
  type JobPositionTranslation,
} from '../../plantilla/domain/jobPositionTranslation';
import {
  LICENCIA_SIN_SUELDO_TEMPLATE_UNAVAILABLE_MESSAGE,
  validateConfiguredLicenciaSinSueldoTemplatePath,
} from '../../configuracion/domain/teletrabajoTemplate';
import type { LicenciaSinSueldoRecord } from './licenciaSinSueldo';
import { unzipDocx, zipDocx, type ZipEntry } from '../../teletrabajo/domain/zip';

const WORD_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface LicenciaSinSueldoWordMarkerMapping {
  marker: string;
  source: string;
}

export interface LicenciaSinSueldoWordResult {
  fileName: string;
  blob: Blob;
  detectedMarkers: LicenciaSinSueldoWordMarkerMapping[];
  emptyMarkers: LicenciaSinSueldoWordMarkerMapping[];
}

const REQUIRED_FIELDS = [
  ['nombreCompleto', 'Nombre completo'],
  ['puestoCast', 'Puesto CAST'],
  ['puestoEus', 'Puesto EUS'],
  ['fechaInicio', 'Fecha inicio'],
  ['fechaFin', 'Fecha fin'],
] as const;

const LICENCIA_SIN_SUELDO_MARKER_MAP = [
  ['«Nombre_Completo»', 'nombreCompleto'],
  ['«Nombre_Corto»', 'nombreCorto'],
  ['«Puesto_CAST»', 'puestoCast'],
  ['«Puesto_CAS»', 'puestoCast'],
  ['«Puesto_EUS»', 'puestoEus'],
  ['«Fecha_Solicitud»', 'fechaSolicitud'],
  ['«Fecha_Inicio»', 'fechaInicio'],
  ['«Fecha_Fin»', 'fechaFin'],
  ['«D/M/A»', 'currentDate'],
  ['D/M/A', 'currentDate'],
] as const;

export const LICENCIA_SIN_SUELDO_WORD_MARKER_SOURCES: readonly LicenciaSinSueldoWordMarkerMapping[] =
  LICENCIA_SIN_SUELDO_MARKER_MAP.map(([marker, source]) => ({ marker, source }));



function parseDateOnly(value: string): { year: number; month: number; day: number } | null {
  const text = value.trim();
  if (!text) return null;

  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };

  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += year > 70 ? 1900 : 2000;
    return { year, month: Number(match[2]), day: Number(match[1]) };
  }

  const date = new Date(text);
  if (!Number.isNaN(date.getTime())) {
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
  }

  return null;
}

function formatDateNumeric(value: string): string {
  const parts = parseDateOnly(value);
  if (!parts) return value.trim();
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${parts.year}`;
}


function findTranslatedPosition(
  puestoCastellano: string,
  translations: readonly JobPositionTranslation[],
): string {
  const normalized = normalizeJobPosition(puestoCastellano);
  if (!normalized) return '';

  return (
    translations.find(
      (translation) => normalizeJobPosition(translation.puestoCastellano) === normalized,
    )?.puestoEuskera ?? ''
  );
}

function resolvePuestoEus(
  plantillaEmployee: Employee | null,
  puestoCast: string,
  translations: readonly JobPositionTranslation[],
): string {
  const puestoEusPlantilla = plantillaEmployee?.puestoEus.trim() ?? '';
  if (puestoEusPlantilla) return puestoEusPlantilla;

  const translated = findTranslatedPosition(puestoCast, translations).trim();
  if (translated) return translated;

  return puestoCast;
}

function extractNombreCorto(nombreCompleto: string): string {
  const commaIndex = nombreCompleto.indexOf(',');
  if (commaIndex < 0) return nombreCompleto.trim();
  return nombreCompleto.slice(commaIndex + 1).trim() || nombreCompleto.trim();
}

function buildWordData(
  record: LicenciaSinSueldoRecord,
  plantillaEmployee: Employee | null,
  jobPositionTranslations: readonly JobPositionTranslation[] = [],
  now = new Date(),
): Record<string, string> {
  const nombreCompleto = record.nombreCompleto || plantillaEmployee?.nombreApellidos || '';
  const puestoCast = plantillaEmployee?.puestoNomina || plantillaEmployee?.puestoOrganizativo || '';
  const puestoEus = resolvePuestoEus(plantillaEmployee, puestoCast, jobPositionTranslations);

  return {
    nombreCompleto,
    nombreCorto: extractNombreCorto(nombreCompleto),
    puestoCast,
    puestoEus,
    fechaSolicitud: formatDateNumeric(record.fechaSolicitud),
    fechaInicio: formatDateNumeric(record.fechaInicio),
    fechaFin: formatDateNumeric(record.fechaFin),
    currentDate: formatDateNumeric(todayIso(now)),
  };
}

function validateWordData(data: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter(([key]) => !String(data[key] ?? '').trim()).map(([, label]) => label);
}



function sourceDescription(marker: string): string {
  return (
    LICENCIA_SIN_SUELDO_WORD_MARKER_SOURCES.find((mapping) => mapping.marker === marker)?.source ??
    ''
  );
}

function sanitizeFileName(value: string, fallback: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '') || fallback
  );
}

function buildFileName(
  record: LicenciaSinSueldoRecord,
  prefix = 'Licencia_sin_sueldo',
): string {
  const nombre = sanitizeFileName(record.nombreCompleto, record.numeroEmpleado || 'SinNombre');
  const inicio = record.fechaInicio.replace(/-/g, '');
  return `${prefix}_${nombre}_${inicio || 'sin_fecha'}.docx`;
}

async function readTemplateFromConfiguredPath(path: string): Promise<ArrayBuffer> {
  const templatePath = validateConfiguredLicenciaSinSueldoTemplatePath(path);
  const api = window.traccion;

  if (!api || (!api.readLicenciaSinSueldoTemplate && !api.readTeletrabajoTemplate)) {
    throw new Error(LICENCIA_SIN_SUELDO_TEMPLATE_UNAVAILABLE_MESSAGE);
  }

  try {
    return api.readLicenciaSinSueldoTemplate
      ? await api.readLicenciaSinSueldoTemplate(templatePath)
      : await api.readTeletrabajoTemplate(templatePath);
  } catch {
    throw new Error(LICENCIA_SIN_SUELDO_TEMPLATE_UNAVAILABLE_MESSAGE);
  }
}

interface GenerateLicenciaSinSueldoDocumentOptions {
  requiredEstado: 'pendiente_firma' | 'denegada';
  estadoError: string;
  fileNamePrefix: string;
}

async function generateLicenciaSinSueldoDocument(
  record: LicenciaSinSueldoRecord,
  plantillaEmployee: Employee | null,
  templatePath: string,
  jobPositionTranslations: readonly JobPositionTranslation[],
  options: GenerateLicenciaSinSueldoDocumentOptions,
): Promise<LicenciaSinSueldoWordResult> {
  if (record.tipo !== 'Licencia sin sueldo') {
    throw new Error('El Word solo está disponible para registros de Licencia sin sueldo.');
  }

  if (record.estado !== options.requiredEstado) {
    throw new Error(options.estadoError);
  }

  const templateBuffer = await readTemplateFromConfiguredPath(templatePath);
  const entries = await unzipDocx(templateBuffer);
  const data = buildWordData(record, plantillaEmployee, jobPositionTranslations);
  const missing = validateWordData(data);

  if (missing.length) {
    throw new Error(`No se puede generar el Word. Faltan datos obligatorios: ${missing.join(', ')}.`);
  }

  const replacements = new Map(
    LICENCIA_SIN_SUELDO_MARKER_MAP.map(([marker, key]) => [marker, String(data[key] ?? '')]),
  );
  const foundMarkers = new Set<string>();
  const outputEntries: ZipEntry[] = entries.map((entry) => {
    if (!/^word\/.*\.xml$/i.test(entry.name)) return entry;
    const xml = textDecoder.decode(entry.data);
    const updated = replaceDocxTextMarkers(xml, replacements, foundMarkers);
    return updated === xml ? entry : { ...entry, data: textEncoder.encode(updated) };
  });
  const detectedMarkers = [...foundMarkers].map((marker) => ({
    marker,
    source: sourceDescription(marker),
  }));
  const emptyMarkers = detectedMarkers.filter((mapping) => !data[mapping.source]);

  return {
    fileName: buildFileName(record, options.fileNamePrefix),
    blob: new Blob([zipDocx(outputEntries).buffer as ArrayBuffer], { type: WORD_MIME_TYPE }),
    detectedMarkers,
    emptyMarkers,
  };
}

export async function generateLicenciaSinSueldoWord(
  record: LicenciaSinSueldoRecord,
  plantillaEmployee: Employee | null,
  templatePath: string,
  jobPositionTranslations: readonly JobPositionTranslation[] = [],
): Promise<LicenciaSinSueldoWordResult> {
  return generateLicenciaSinSueldoDocument(
    record,
    plantillaEmployee,
    templatePath,
    jobPositionTranslations,
    {
      requiredEstado: 'pendiente_firma',
      estadoError: 'El Word solo puede generarse cuando la licencia está pendiente de firma.',
      fileNamePrefix: 'Licencia_sin_sueldo',
    },
  );
}

export async function generateDenegacionLicenciaSinSueldoWord(
  record: LicenciaSinSueldoRecord,
  plantillaEmployee: Employee | null,
  templatePath: string,
  jobPositionTranslations: readonly JobPositionTranslation[] = [],
): Promise<LicenciaSinSueldoWordResult> {
  return generateLicenciaSinSueldoDocument(
    record,
    plantillaEmployee,
    templatePath,
    jobPositionTranslations,
    {
      requiredEstado: 'denegada',
      estadoError: 'El Word de denegación solo puede generarse cuando la licencia está denegada.',
      fileNamePrefix: 'Denegacion_licencia_sin_sueldo',
    },
  );
}
