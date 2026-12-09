import { FileCheck2, FolderOpen, Inbox, Paperclip, UsersRound, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSessionViewState } from '../../../hooks/useSessionViewState';
import { useConfiguracionStore } from '../../configuracion/store/useConfiguracionStore';
import { useEmployeeStore } from '../../plantilla/store/useEmployeeStore';
import {
  findEmployeeCandidates,
  normalizeEmail,
  type OutlookMessageInspection,
  type SchoolHelpArchiveResult,
} from '../domain/ayudaEscolar';
import { useAyudaEscolarStore } from '../store/useAyudaEscolarStore';
import type { ModuleHelpSection } from '../../../components/ModuleHelp';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable, type DataTableColumn } from '../../../shared/table/DataTable';
import { useTableViewPreferences } from '../../../shared/table/useTableViewPreferences';
import { SearchField } from '../../../components/ui/SearchField';
import { FilterSelect } from '../../../components/ui/FilterSelect';
import { buildSchoolHelpRows, filterSchoolHelpRows, type SchoolHelpFilter, type SchoolHelpRow } from './schoolHelpTracking';


const AYUDA_ESCOLAR_HELP_SECTIONS: ModuleHelpSection[] = [
  { title: 'Para qué sirve', items: ['Recibe correos .msg de Outlook con documentación de Ayuda Escolar, identifica a la persona de Plantilla y archiva sus adjuntos en la carpeta configurada.', 'Mantiene un seguimiento compartido de qué personas han enviado documentación y qué archivos se archivaron.'] },
  { title: 'Flujo recomendado', ordered: true, items: ['Comprobar en Ajustes la carpeta de Ayuda Escolar correspondiente.', 'Arrastrar el correo .msg de Outlook al área de importación o seleccionarlo desde el botón.', 'Revisar remitente, adjuntos y la persona propuesta antes de guardar.', 'Si el correo se envía en nombre de otra persona, marcar esa opción y seleccionar manualmente a la persona correcta.', 'Confirmar el archivado y comprobar que aparece en el listado de documentación recibida.'] },
  { title: 'Identificación de la persona', items: ['TrAcción compara los datos del remitente con Plantilla y propone candidatos; las normalizaciones permiten resolver variaciones habituales de nombres y tildes.', 'Si el correo del remitente no está todavía en Plantilla y la identificación es inequívoca, el proceso puede incorporarlo a la ficha de la persona.', 'Si el correo ya pertenece a otra persona de Plantilla, TrAcción avisa del conflicto y no debe archivarse hasta revisar la selección.'] },
  { title: 'En nombre de otra persona', items: ['Marca «envía en nombre de otro» cuando el remitente del correo no sea la persona cuya documentación se está presentando.', 'En ese caso selecciona expresamente a la persona destinataria del trámite. El seguimiento queda asociado a ella y conserva la referencia del remitente sin utilizar su correo como identificación de la persona seleccionada.'] },
  { title: 'Archivos e histórico', items: ['No se guarda nada al arrastrar el correo: primero se inspeccionan remitente y adjuntos y después debes confirmar la persona.', 'Los adjuntos se archivan con el nombre de la persona en la ruta configurada; si es necesario se utilizan sufijos para no sobrescribir archivos existentes.', 'El listado permite comprobar documentación recibida, número de archivos y registros anteriores de cada persona.'] },
  { title: 'Si algo no encaja', items: ['Si Outlook no entrega directamente el archivo al arrastrarlo, guarda primero el mensaje como .msg y selecciónalo desde la pantalla.', 'Un correo sin adjuntos puede inspeccionarse, pero no aporta documentación que archivar.', 'Si la carpeta no está configurada o no está disponible, corrige la ruta en Ajustes antes de confirmar el archivado.'] },
];

type SchoolHelpColumnId = 'employeeId' | 'person' | 'sent' | 'latest' | 'files';
const schoolHelpColumnIds: SchoolHelpColumnId[] = ['employeeId', 'person', 'sent', 'latest', 'files'];

const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-metro-red px-3 py-2 text-sm font-semibold text-white transition hover:bg-metro-dark disabled:cursor-not-allowed disabled:opacity-50';

export function AyudaEscolarPage() {
  const employees = useEmployeeStore((state) => state.employees);
  const loadEmployees = useEmployeeStore((state) => state.load);
  const updateEmployeeEmail = useEmployeeStore((state) => state.updateEmail);
  const records = useAyudaEscolarStore((state) => state.records);
  const loadRecords = useAyudaEscolarStore((state) => state.load);
  const addRecord = useAyudaEscolarStore((state) => state.add);
  const basePath = useConfiguracionStore((state) => state.rutaAyudaEscolar);
  const loadConfig = useConfiguracionStore((state) => state.load);
  const [messageFile, setMessageFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<OutlookMessageInspection | null>(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [sentOnBehalfOfAnother, setSentOnBehalfOfAnother] = useState(false);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isDropActive, setIsDropActive] = useState(false);
  const [query, setQuery] = useState('');
  const [trackingFilter, setTrackingFilter] = useSessionViewState<SchoolHelpFilter>('ayudaEscolar.tracking', 'received');
  const busyRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { preferences: tablePreferences, setSort: setTableSort, setColumnWidth, setColumnOrder, resetColumnWidths } = useTableViewPreferences<SchoolHelpColumnId>({
    storageKey: 'traccion.tableView.ayudaEscolar.seguimiento',
    defaultPreferences: { sort: null, columnWidths: {}, columnOrder: null },
    validColumnIds: schoolHelpColumnIds,
  });

  useEffect(() => {
    loadEmployees();
    loadRecords();
    loadConfig();
  }, [loadConfig, loadEmployees, loadRecords]);

  const visibleEmployees = useMemo(() => employees.filter((employee) => !employee.deletedAt), [employees]);
  const alphabeticEmployees = useMemo(
    () => [...visibleEmployees].sort((first, second) =>
      first.nombreApellidos.localeCompare(second.nombreApellidos, 'es', {
        sensitivity: 'base',
        numeric: true,
      }),
    ),
    [visibleEmployees],
  );
  const candidates = useMemo(
    () => (inspection && !sentOnBehalfOfAnother ? findEmployeeCandidates(inspection.senderName, visibleEmployees, inspection.senderEmail) : []),
    [inspection, sentOnBehalfOfAnother, visibleEmployees],
  );

  const selectedEmployee = useMemo(
    () => visibleEmployees.find((employee) => employee.empleado === selectedEmployeeId) ?? null,
    [selectedEmployeeId, visibleEmployees],
  );
  const incomingEmail = normalizeEmail(inspection?.senderEmail ?? '');
  const selectedEmail = normalizeEmail(selectedEmployee?.email ?? '');
  const emailOwner = useMemo(
    () => incomingEmail ? visibleEmployees.find((employee) => normalizeEmail(employee.email ?? '') === incomingEmail) ?? null : null,
    [incomingEmail, visibleEmployees],
  );
  const emailConflict = Boolean(!sentOnBehalfOfAnother && incomingEmail && selectedEmployee && selectedEmail && selectedEmail !== incomingEmail);
  const duplicateEmailConflict = Boolean(!sentOnBehalfOfAnother && emailOwner && selectedEmployee && emailOwner.empleado !== selectedEmployee.empleado);
  const willLearnEmail = Boolean(!sentOnBehalfOfAnother && incomingEmail && selectedEmployee && !selectedEmail && !duplicateEmailConflict);

  const allRows = useMemo(() => buildSchoolHelpRows(visibleEmployees, records), [records, visibleEmployees]);
  const employeeRows = useMemo(() => filterSchoolHelpRows(allRows, trackingFilter, query), [allRows, trackingFilter, query]);

  const trackingColumns = useMemo<Array<DataTableColumn<SchoolHelpRow, SchoolHelpColumnId>>>(() => [
    { id: 'employeeId', header: 'Nº empleado', accessor: (row) => row.employee.empleado, render: (row) => <span className="font-semibold text-metro-text">{row.employee.empleado}</span>, width: 125, minWidth: 105, tone: 'identity' },
    { id: 'person', header: 'Persona', accessor: (row) => row.employee.nombreApellidos, render: (row) => <span className="text-metro-text">{row.employee.nombreApellidos}</span>, width: 300, minWidth: 210 },
    { id: 'sent', header: 'Documentación enviada', accessor: (row) => row.latest ? 1 : 0, render: (row) => <span className={`rounded-full px-2 py-1 text-xs font-semibold ${row.latest ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{row.latest ? 'Sí' : 'No'}</span>, width: 185, minWidth: 160 },
    { id: 'latest', header: 'Última documentación', accessor: (row) => row.latest ? new Date(row.latest.archivedAt) : null, emptyValuesLast: true, render: (row) => <span className="text-metro-muted">{row.latest ? new Date(row.latest.archivedAt).toLocaleDateString('es-ES') : '—'}</span>, width: 175, minWidth: 150 },
    { id: 'files', header: 'Archivos', accessor: (row) => row.count, render: (row) => <span className="font-semibold text-metro-text">{row.count}</span>, width: 100, minWidth: 85, className: 'text-right', headerClassName: 'text-right' },
  ], []);

  const inspectFile = async (file: File) => {
    if (busyRef.current) return;
    setMessageFile(file);
    setInspection(null);
    setSelectedEmployeeId('');
    setSentOnBehalfOfAnother(false);
    if (!/\.msg$/i.test(file.name)) {
      setStatus('El archivo debe ser un correo de Outlook en formato .msg.');
      setIsError(true);
      return;
    }
    if (!window.traccion?.inspectSchoolHelpMessage) {
      setStatus('La lectura de correos solo está disponible en la aplicación de escritorio.');
      setIsError(true);
      return;
    }
    busyRef.current = true;
    setIsBusy(true);
    setStatus('Leyendo correo y adjuntos…');
    setIsError(false);
    try {
      const result = await window.traccion.inspectSchoolHelpMessage(file.name, await file.arrayBuffer());
      if (!result.ok || !result.inspection) throw new Error(result.message);
      setInspection(result.inspection);
      const matches = findEmployeeCandidates(result.inspection.senderName, useEmployeeStore.getState().employees.filter((item) => !item.deletedAt), result.inspection.senderEmail);
      setSelectedEmployeeId(matches.length === 1 ? matches[0].empleado : '');
      setStatus(result.inspection.attachments.length ? 'Correo leído. Revisa la persona identificada antes de archivar.' : 'El correo no contiene adjuntos.');
      setIsError(result.inspection.attachments.length === 0);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'No se ha podido leer el correo.');
      setIsError(true);
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  };

  const archive = async () => {
    if (busyRef.current || !messageFile || !inspection || !selectedEmployeeId || !basePath) return;
    const employee = selectedEmployee;
    if (!employee || !window.traccion?.archiveSchoolHelpMessage) return;
    if (duplicateEmailConflict) {
      setStatus(`El correo ${inspection.senderEmail} ya está asociado en Plantilla a ${emailOwner?.nombreApellidos}. Revisa la persona antes de continuar.`);
      setIsError(true);
      return;
    }
    busyRef.current = true;
    setIsBusy(true);
    setStatus('Guardando documentación…');
    setIsError(false);
    try {
      const result: SchoolHelpArchiveResult = await window.traccion.archiveSchoolHelpMessage({
        fileName: messageFile.name,
        buffer: await messageFile.arrayBuffer(),
        basePath,
        employeeName: employee.nombreApellidos,
      });
      if (!result.ok || !result.files) throw new Error(result.message);
      const recordResult = await addRecord({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        employeeId: employee.empleado,
        employeeName: employee.nombreApellidos,
        senderName: inspection.senderName,
        senderEmail: inspection.senderEmail,
        sentOnBehalfOfAnother,
        subject: inspection.subject,
        receivedAt: inspection.receivedAt,
        archivedAt: new Date().toISOString(),
        files: result.files,
      });
      if (!recordResult.ok) {
        throw new Error(
          `Los archivos se han archivado, pero no se ha podido registrar el seguimiento en la base compartida: ${recordResult.message}`,
        );
      }
      let learnedSuffix = '';
      if (willLearnEmail) {
        const emailResult = await updateEmployeeEmail(employee.empleado, incomingEmail);
        learnedSuffix = emailResult.ok ? ` Correo ${incomingEmail} incorporado a Plantilla.` : ` ${emailResult.message}`;
      }
      const conflictSuffix = emailConflict ? ` El correo de Plantilla (${employee.email}) se mantiene sin cambios.` : '';
      setStatus(`${result.files.length} archivo${result.files.length === 1 ? '' : 's'} guardado${result.files.length === 1 ? '' : 's'} correctamente.${learnedSuffix}${conflictSuffix}`);
      setMessageFile(null);
      setInspection(null);
      setSelectedEmployeeId('');
      setSentOnBehalfOfAnother(false);
      setIsError(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'No se ha podido archivar la documentación.');
      setIsError(true);
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  };

  const documentedPeople = allRows.filter((row) => row.latest).length;
  const pendingPeople = allRows.length - documentedPeople;

  return (
    <section className="space-y-4">
      <PageHeader
        title="Ayuda escolar"
        helpSections={AYUDA_ESCOLAR_HELP_SECTIONS}
        helpSubtitle="Guía rápida para recibir correos, identificar personas y archivar documentación."
      />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-metro-border bg-metro-surface px-3 py-2 shadow-card">
        <p className="text-xs text-metro-muted">Arrastra un correo de Outlook para identificar a la persona y archivar sus adjuntos. El listado refleja documentación registrada, no el derecho a la ayuda.</p>
        <div className="min-w-0 text-xs text-metro-muted">Carpeta: <span className="font-semibold text-metro-text">{basePath || 'Sin configurar'}</span></div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {([
          { label: 'Personas', value: visibleEmployees.length, Icon: UsersRound },
          { label: 'Documentación recibida', value: documentedPeople, Icon: FileCheck2 },
          { label: 'Sin documentación registrada', value: pendingPeople, Icon: Inbox },
        ] satisfies Array<{ label: string; value: number; Icon: LucideIcon }>).map(({ label, value, Icon }) => (
          <div className="rounded-2xl border border-metro-border bg-metro-surface p-4 shadow-card" key={label}>
            <div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-wide text-metro-muted">{label}</span><Icon className="text-metro-red" size={18} /></div>
            <p className="mt-2 text-2xl font-bold text-metro-text">{value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-metro-border bg-metro-surface p-4 shadow-card">
        <div
          className={`flex min-h-[135px] flex-col items-center justify-center rounded-2xl border-2 border-dashed p-4 text-center transition ${isDropActive ? 'border-metro-red bg-metro-red/10' : 'border-metro-border bg-metro-panel'}`}
          onDragEnter={(event) => { event.preventDefault(); setIsDropActive(true); }}
          onDragLeave={(event) => { event.preventDefault(); setIsDropActive(false); }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault(); setIsDropActive(false);
            if (busyRef.current) return;
            const file = Array.from(event.dataTransfer.files || []).find((item) => /\.msg$/i.test(item.name));
            if (file) void inspectFile(file);
            else { setStatus('Arrastra un correo .msg de Outlook. Si Outlook no entrega el archivo directamente, guárdalo primero como .msg.'); setIsError(true); }
          }}
        >
          <Paperclip className="mb-2 text-metro-red" size={26} />
          <p className="font-semibold text-metro-text">Arrastra aquí un correo de Outlook 2019</p>
          <p className="mt-1 text-xs text-metro-muted">Se leerán remitente y adjuntos. No se guardará nada hasta confirmar la persona.</p>
          <button className="mt-3 inline-flex items-center gap-2 rounded-lg border border-metro-border bg-metro-surface px-3 py-2 text-sm font-semibold text-metro-text hover:border-metro-red" disabled={isBusy} onClick={() => inputRef.current?.click()} type="button"><FolderOpen size={15}/> Seleccionar .msg</button>
          <input ref={inputRef} className="hidden" accept=".msg" type="file" onChange={(event) => { const file = event.target.files?.[0]; if (file) void inspectFile(file); event.currentTarget.value = ''; }} />
        </div>

        {inspection && (
          <div className="mt-4 grid gap-4 rounded-xl border border-metro-border bg-metro-panel p-4 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
            <div><p className="text-xs font-semibold uppercase text-metro-muted">Remitente detectado</p><p className="mt-1 font-semibold text-metro-text">{inspection.senderName || 'Sin nombre detectado'}</p><p className="text-xs text-metro-muted">{inspection.senderEmail}</p></div>
            <div>
              <label className="text-xs font-semibold text-metro-muted">Persona de Plantilla
                <select className="mt-1 w-full rounded-lg border border-metro-border bg-metro-surface px-3 py-2 text-sm text-metro-text outline-none focus:border-metro-red" disabled={isBusy} value={selectedEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)}>
                  <option value="">Seleccionar persona…</option>
                  {alphabeticEmployees.map((employee) => <option key={employee.empleado} value={employee.empleado}>{employee.empleado} · {employee.nombreApellidos}</option>)}
                </select>
              </label>
              <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-lg border border-metro-border bg-metro-surface px-3 py-2 text-xs text-metro-text">
                <input
                  className="mt-0.5 h-4 w-4 accent-metro-red"
                  checked={sentOnBehalfOfAnother}
                  disabled={isBusy}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSentOnBehalfOfAnother(checked);
                    if (checked) setSelectedEmployeeId('');
                    else {
                      const matches = findEmployeeCandidates(inspection.senderName, visibleEmployees, inspection.senderEmail);
                      setSelectedEmployeeId(matches.length === 1 ? matches[0].empleado : '');
                    }
                  }}
                  type="checkbox"
                />
                <span>
                  <span className="font-semibold">Envía en nombre de otra persona</span>
                  <span className="mt-0.5 block text-[11px] text-metro-muted">El email del remitente no se incorporará ni modificará en Plantilla. Los archivos se guardarán con el nombre de la persona seleccionada.</span>
                </span>
              </label>
              {candidates.length > 1 && !selectedEmployeeId && <span className="mt-1 block text-[11px] text-amber-600">Hay varias coincidencias posibles. Selecciona manualmente.</span>}
              {sentOnBehalfOfAnother && !selectedEmployeeId && <span className="mt-1 block text-[11px] text-amber-600">Selecciona la persona a la que corresponde realmente la documentación.</span>}
              {willLearnEmail && <span className="mt-1 block text-[11px] text-emerald-600">Al archivar se añadirá {incomingEmail} a la ficha de Plantilla.</span>}
              {emailConflict && <span className="mt-1 block text-[11px] text-amber-600">La ficha ya contiene {selectedEmployee?.email}. No se sobrescribirá automáticamente.</span>}
              {duplicateEmailConflict && <span className="mt-1 block text-[11px] text-red-600">Este correo ya pertenece a {emailOwner?.nombreApellidos}. Revisa la selección.</span>}
            </div>
            <button className={buttonClass} disabled={isBusy || !basePath || !selectedEmployeeId || inspection.attachments.length === 0 || duplicateEmailConflict} onClick={() => void archive()} type="button"><FileCheck2 size={16}/> Archivar documentación</button>
            <div className="lg:col-span-3 text-xs text-metro-muted">Asunto: <span className="font-medium text-metro-text">{inspection.subject || 'Sin asunto'}</span> · Adjuntos: <span className="font-medium text-metro-text">{inspection.attachments.length}</span>{!basePath && <span className="ml-2 font-semibold text-metro-red">Configura primero la carpeta en Ajustes.</span>}</div>
          </div>
        )}
        {status && <p role="status" className={`mt-3 text-xs font-semibold ${isError ? 'text-red-600' : 'text-emerald-600'}`}>{status}</p>}
      </div>

      <div className="rounded-2xl border border-metro-border bg-metro-surface p-4 shadow-card">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div><h3 className="font-bold text-metro-text">Seguimiento de documentación</h3><p className="text-xs text-metro-muted">El estado se calcula a partir de la documentación archivada.</p></div>
          <div className="flex flex-wrap gap-2">
            <SearchField aria-label="Buscar persona en Ayuda Escolar" placeholder="Buscar persona o nº empleado" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery('')} />
            <FilterSelect aria-label="Filtrar documentación" value={trackingFilter} onChange={(event) => setTrackingFilter(event.target.value as SchoolHelpFilter)}
              wrapperClassName="w-60" options={[
                { value: 'received', label: `Recibida (${documentedPeople})` },
                { value: 'pending', label: `Sin documentación registrada (${pendingPeople})` },
                { value: 'all', label: `Todas las personas (${allRows.length})` },
              ]} />
          </div>
        </div>
        <DataTable
          ariaLabel="Seguimiento de documentación de Ayuda Escolar"
          columns={trackingColumns}
          rows={employeeRows}
          getRowId={(row) => row.employee.empleado}
          sort={tablePreferences.sort}
          onSortChange={setTableSort}
          columnWidths={tablePreferences.columnWidths}
          onColumnWidthChange={setColumnWidth}
          onResetColumnWidths={resetColumnWidths}
          columnOrder={tablePreferences.columnOrder}
          onColumnOrderChange={setColumnOrder}
          emptyMessage="No hay personas que coincidan con los filtros seleccionados."
          strongZebra
          maxHeightClassName="max-h-[46vh]"
        />
      </div>
    </section>
  );
}
