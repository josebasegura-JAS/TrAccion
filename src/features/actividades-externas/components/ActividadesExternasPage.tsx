import { useEffect, useMemo, useState } from 'react';
import { useSessionViewState } from '../../../hooks/useSessionViewState';
import { Eye, RefreshCw, FileSpreadsheet, Mail, Plus, Printer } from 'lucide-react';
import { useAppDialog } from '../../../hooks/useAppDialog';
import type { ModuleHelpSection } from '../../../components/ModuleHelp';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActionButton } from '../../../components/ui/ActionButton';
import { SearchField } from '../../../components/ui/SearchField';
import { FilterSelect } from '../../../components/ui/FilterSelect';
import { Toolbar } from '../../../components/ui/Toolbar';
import { StatusBadge } from '../../../components/ui/StatusBadge';
import { DataTable, type DataTableColumn } from '../../../shared/table/DataTable';
import { useTableViewPreferences } from '../../../shared/table/useTableViewPreferences';
import { activityCommunicationLabel, filterActivityQueue, matchesActivityQueue, type ActivityQueueFilter } from './activityQueue';
import { useEmployeeStore } from '../../plantilla/store/useEmployeeStore';
import { buildActividadMail, type ActividadExterna, type ActividadExternaEstado } from '../domain/actividadExterna';
import { useActividadesExternasStore } from '../store/useActividadesExternasStore';
import { syncActividadesExternasExcelBackup } from '../services/actividadesExternasExcelBackup';

const ACTIVIDADES_EXTERNAS_HELP_SECTIONS: ModuleHelpSection[] = [
  {
    title: 'Alta y búsqueda',
    ordered: true,
    items: [
      'La bandeja muestra inicialmente las solicitudes por resolver o comunicar. Filtra por trámite, comunicaciones pendientes, año o búsqueda; puedes consultar todas las solicitudes, incluidas las rechazadas y denegadas. Selecciona una fila para consultar el detalle.',
      'Pulsa «Nueva solicitud» y busca a la persona por número de empleado, nombre o apellidos. Selecciona una sugerencia de Plantilla.',
      'Describe la actividad, indica la fecha de solicitud y marca si es remunerada. Al guardar queda pendiente de resolución.',
    ],
  },
  {
    title: 'Resolución',
    items: [
      'RRLL puede rechazar la solicitud o elevarla con propuesta favorable al Comité de Dirección.',
      'El Comité de Dirección decide aprobar o denegar las solicitudes elevadas. El rechazo o denegación requiere motivo.',
      'Las observaciones se conservan en el registro. Después de autorizar, utiliza «Preparar correo en Outlook» para abrir un borrador con el nombre de pila y el puesto de Plantilla. El correo no se envía automáticamente.',
      'No es posible aprobar directamente una solicitud sin propuesta favorable previa de RRLL.',
    ],
  },
  {
    title: 'Edición y eliminación',
    items: [
      'Editar permite corregir actividad, fecha, remuneración y observaciones RRLL, conservando la resolución del Comité de Dirección.',
      'Eliminar pide confirmación y borra la solicitud de la base compartida. Comprueba los datos antes de confirmar.',
      'Si otro usuario ha modificado la solicitud, TrAcción evita sobrescribirla y solicita recargar.',
    ],
  },
  {
    title: 'Outlook y envío',
    items: [
      'La aprobación del Comité de Dirección guarda la resolución. Después, «Preparar correo en Outlook» abre el borrador (sin enviarlo) y muestra el resultado junto al botón. El destinatario procede de Plantilla o de la solicitud; si falta, se deja vacío. Revisa el puesto antes de enviarlo.',
      'Abrir un borrador no confirma el envío: usa «Confirmar envío manualmente» solo después de enviarlo realmente.',
    ],
  },
  {
    title: 'Excel espejo y Ajustes',
    items: [
      'En Ajustes configura la carpeta compartida del Excel de Actividades Externas. La aplicación genera «Actividades_Externas.xlsx» con todas las solicitudes.',
      'El Excel se actualiza al crear, editar, eliminar, resolver o modificar la comunicación. «Actualizar Excel» permite regenerarlo manualmente.',
      'Si falla la actualización del Excel, se muestra un aviso; el guardado ya confirmado en SQLite no se deshace. Comprueba la ruta y regenera el Excel.',
    ],
  },
];

const COLUMN_IDS = ['empleado', 'nombre', 'actividad', 'fecha', 'estado', 'comunicacion', 'actualizacion', 'acciones'] as const;
type ActivityColumnId = (typeof COLUMN_IDS)[number];

const today = () => {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const label = (status: ActividadExternaEstado) => ({ pendiente: 'Pendiente de RRLL', propuesta: 'Pendiente de Comité de Dirección', rechazada_rrll: 'Rechazada por RRLL', autorizada: 'Autorizada por Comité de Dirección', denegada: 'Denegada por Comité de Dirección' } as const)[status];

export function ActividadesExternasPage() {
  const employees = useEmployeeStore((state) => state.employees);
  const loadEmployees = useEmployeeStore((state) => state.load);
  const { records, load, create, update, remove, resolve, setComunicacion } = useActividadesExternasStore();
  const [employeeId, setEmployeeId] = useState('');
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [showEmployeeSuggestions, setShowEmployeeSuggestions] = useState(false);
  const [activity, setActivity] = useState('');
  const [date, setDate] = useState(today());
  const [paid, setPaid] = useState(false);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useSessionViewState<ActivityQueueFilter>('actividades.status', 'porTramitar');
  const [yearFilter, setYearFilter] = useSessionViewState<string>('actividades.year', 'todos');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [outlookStatus, setOutlookStatus] = useState<{ recordId: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [resolution, setResolution] = useState<{ record: ActividadExterna; estado: 'propuesta' | 'rechazada_rrll' | 'autorizada' | 'denegada' } | null>(null);
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState<ActividadExterna | null>(null);
  const [editActivity, setEditActivity] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editPaid, setEditPaid] = useState(false);
  const [editRrllNotes, setEditRrllNotes] = useState('');
  const { confirm, dialogNode } = useAppDialog();
  const startEdit = (record: ActividadExterna) => {
    setEditing(record); setEditActivity(record.actividad); setEditDate(record.fechaSolicitud); setEditPaid(record.remunerada); setEditRrllNotes(record.observacionesRrll ?? '');
  };
  const requestDelete = async (record: ActividadExterna) => {
    const accepted = await confirm(`Se eliminará definitivamente la solicitud de ${record.nombre}. Esta acción no se puede deshacer.`, {
      title: 'Eliminar actividad externa', confirmLabel: 'Eliminar', cancelLabel: 'Cancelar', danger: true,
    });
    if (accepted) await act(() => remove(record.id), () => { setEditing(null); setSelectedRecordId((id) => id === record.id ? null : id); });
  };

  useEffect(() => { loadEmployees(); load(); }, [loadEmployees, load]);
  const employee = employees.find((item) => item.empleado === employeeId && !item.deletedAt);
  const employeeSuggestions = useMemo(() => {
    const query = employeeQuery.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!query) return [];
    return employees.filter((item) => !item.deletedAt && [item.empleado, item.nombreApellidos].some((value) => value.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(query))).slice(0, 10);
  }, [employees, employeeQuery]);
  const matchingRecords = useMemo(() => filterActivityQueue(records, filter, yearFilter, 'todos'), [records, filter, yearFilter]);
  const visible = useMemo(() => matchingRecords.filter((record) => matchesActivityQueue(record, statusFilter)), [matchingRecords, statusFilter]);
  const record = records.find((item) => item.id === selectedRecordId);
  const { preferences, setSort, setColumnWidth, setColumnOrder, resetColumnWidths } = useTableViewPreferences<ActivityColumnId>({
    storageKey: 'traccion.tableView.actividadesExternas.main',
    defaultPreferences: { sort: null, columnWidths: {}, columnOrder: null },
    validColumnIds: COLUMN_IDS,
  });
  const years = useMemo(() => Array.from(new Set(records.map((item) => item.fechaSolicitud.slice(0, 4)))).filter((year) => /^\d{4}$/.test(year)).sort().reverse(), [records]);
  const act = async (operation: () => Promise<{ok: boolean; message: string}>, after?: () => void) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await operation();
      setMessage(result.message);
      if (result.ok) after?.();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se ha podido completar la operación.');
    } finally { setBusy(false); }
  };
  const openDraft = async (record: ActividadExterna) => {
    const report = (text: string) => {
      setOutlookStatus({ recordId: record.id, text });
      setMessage(text);
    };
    if (!window.traccion?.createOutlookDraft) {
      report('No está disponible la integración con Outlook de escritorio en esta instalación.');
      return;
    }
    setBusy(true);
    report('Abriendo borrador en Outlook…');
    try {
      const person = employees.find((item) => item.empleado === record.empleado && !item.deletedAt);
      const puesto = person?.puestoOrganizativo?.trim() || person?.puestoNomina?.trim();
      const email = person?.email?.trim() || record.email.trim();
      const mail = buildActividadMail({ ...record, nombre: person?.nombreApellidos?.trim() || record.nombre }, puesto);
      const result = await window.traccion.createOutlookDraft({ ...mail, to: email ? [email] : [], cc: [] });
      if (!result.ok) {
        report(`Outlook no ha abierto el borrador: ${result.message}`);
        return;
      }
      const saved = await setComunicacion(record.id, 'borrador');
      const missing = [!email && 'destinatario', record.estado === 'autorizada' && !puesto && 'puesto de trabajo'].filter(Boolean);
      report(saved.ok
        ? `Borrador abierto en Outlook; NO se ha enviado.${missing.length ? ` Completa manualmente: ${missing.join(' y ')}.` : ''}`
        : `Borrador abierto en Outlook, pero no se pudo registrar el estado de comunicación: ${saved.message}`);
    } catch (error) {
      report(`No se ha podido abrir Outlook: ${error instanceof Error ? error.message : 'error desconocido'}`);
    } finally {
      setBusy(false);
    }
  };
  const selectRecord = (item: ActividadExterna) => setSelectedRecordId((id) => id === item.id ? null : item.id);
  const columns: DataTableColumn<ActividadExterna, ActivityColumnId>[] = [
    { id: 'empleado', header: 'Nº', width: 78, accessor: (item) => item.empleado },
    { id: 'nombre', header: 'Nombre', width: 180, accessor: (item) => item.nombre },
    { id: 'actividad', header: 'Actividad', width: 235, accessor: (item) => item.actividad, render: (item) => <span className="block truncate" title={item.actividad}>{item.actividad}</span> },
    { id: 'fecha', header: 'Solicitud', width: 112, accessor: (item) => item.fechaSolicitud },
    { id: 'estado', header: 'Trámite', width: 195, accessor: (item) => label(item.estado), render: (item) => <StatusBadge size="xs" title={label(item.estado)} tone={item.estado === 'autorizada' ? 'success' : item.estado === 'pendiente' || item.estado === 'propuesta' ? 'warning' : 'error'}>{label(item.estado)}</StatusBadge> },
    { id: 'comunicacion', header: 'Comunicación', width: 160, accessor: activityCommunicationLabel, render: (item) => <span className="text-xs">{activityCommunicationLabel(item)}</span> },
    { id: 'actualizacion', header: 'Actualización', width: 112, accessor: (item) => item.fechaResolucion || item.updatedAt, render: (item) => (item.fechaResolucion || item.updatedAt).slice(0, 10) },
    { id: 'acciones', header: 'Acciones', width: 125, isActionColumn: true, sortable: false, render: (item) => <ActionButton icon={Eye} size="sm" variant="secondary" aria-label={`Abrir solicitud de ${item.nombre}`} onClick={(event) => { event.stopPropagation(); selectRecord(item); }}>{item.estado === 'pendiente' ? 'Revisar' : item.estado === 'propuesta' ? 'Resolver' : 'Ver detalle'}</ActionButton> },
  ];
  const queueOptions: { value: ActivityQueueFilter; label: string }[] = [
    { value: 'porTramitar', label: 'Trabajo pendiente' },
    { value: 'porResolver', label: 'Por resolver' }, { value: 'pendiente', label: 'Pendientes RRLL' },
    { value: 'propuesta', label: 'Pendientes Comité de Dirección' }, { value: 'porComunicar', label: 'Por comunicar' },
    { value: 'autorizada', label: 'Autorizadas' }, { value: 'historico', label: 'Rechazadas y denegadas' },
    { value: 'rechazada_rrll', label: 'Rechazadas RRLL' }, { value: 'denegada', label: 'Denegadas Comité de Dirección' },
    { value: 'todos', label: 'Todas las solicitudes' },
  ];
  return <section className="space-y-3">
    <PageHeader title="Actividades Externas" helpSections={ACTIVIDADES_EXTERNAS_HELP_SECTIONS} helpSubtitle="Solicitudes de compatibilidad, resolución y comunicaciones." />
    <div className="rounded-2xl border border-metro-border bg-metro-panel p-2">
      <Toolbar filters={<>
        <SearchField aria-label="Buscar solicitudes" value={filter} onChange={(event) => setFilter(event.target.value)} onClear={() => setFilter('')} placeholder="Número, nombre o actividad" />
        <FilterSelect aria-label="Filtrar estado" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as ActivityQueueFilter)} wrapperClassName="w-60" options={queueOptions.map((option) => ({ ...option, label: `${option.label} (${matchingRecords.filter((item) => matchesActivityQueue(item, option.value)).length})` }))} />
        <FilterSelect aria-label="Filtrar año" value={yearFilter} onChange={(event) => setYearFilter(event.target.value)} wrapperClassName="w-32" options={[{ value: 'todos', label: 'Todos los años' }, ...Array.from(new Set([...(yearFilter === 'todos' ? [] : [yearFilter]), ...years])).sort().reverse()]} />
        {(filter || statusFilter !== 'porTramitar' || yearFilter !== 'todos') && <ActionButton variant="secondary" onClick={() => { setFilter(''); setStatusFilter('porTramitar'); setYearFilter('todos'); }}>Restablecer bandeja</ActionButton>}
      </>} actions={<>
        <ActionButton icon={RefreshCw} variant="secondary" disabled={busy} onClick={() => load()}>Recargar</ActionButton>
        <ActionButton icon={FileSpreadsheet} variant="secondary" disabled={busy} onClick={() => void act(async () => { const warning = await syncActividadesExternasExcelBackup(useActividadesExternasStore.getState().records, true); return { ok: !warning, message: warning || 'Excel espejo actualizado.' }; })}>Actualizar Excel</ActionButton>
        <ActionButton icon={Printer} variant="secondary" onClick={() => window.print()}>Imprimir vista</ActionButton>
        <ActionButton icon={Plus} variant="add" disabled={busy} onClick={() => setCreating((value) => !value)}>Nueva solicitud</ActionButton>
      </>} />
      {creating && <form className="mb-3 space-y-3 rounded-xl border border-metro-border bg-metro-surface p-3" onSubmit={(event) => {
        event.preventDefault();
        if (!employee) { setMessage('Selecciona una persona activa de Plantilla.'); return; }
        void act(() => create({ empleado: employee.empleado, nombre: employee.nombreApellidos, email: employee.email, actividad: activity, fechaSolicitud: date, remunerada: paid }), () => {
          setCreating(false); setEmployeeId(''); setEmployeeQuery(''); setActivity(''); setDate(today()); setPaid(false); setStatusFilter('porTramitar'); setFilter(''); setYearFilter('todos');
        });
      }}>
        <div className="relative">
          <label className="block text-xs font-semibold text-metro-text" htmlFor="actividad-employee-search">Buscar persona por número o nombre y apellidos</label>
          <input id="actividad-employee-search" required value={employeeQuery} autoComplete="off"
            onChange={(event) => { setEmployeeQuery(event.target.value); setEmployeeId(''); setShowEmployeeSuggestions(true); }}
            onFocus={() => setShowEmployeeSuggestions(true)}
            onBlur={() => window.setTimeout(() => setShowEmployeeSuggestions(false), 150)}
            placeholder="Número de empleado o nombre..."
            className="mt-1 w-full rounded-lg border border-metro-border bg-metro-panel p-2 text-sm text-metro-text" />
          {showEmployeeSuggestions && employeeSuggestions.length > 0 && <div className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-metro-border bg-metro-surface shadow-xl">
            {employeeSuggestions.map((item) => <button key={item.empleado} type="button" onMouseDown={(event) => event.preventDefault()}
              onClick={() => { setEmployeeId(item.empleado); setEmployeeQuery(`${item.empleado} · ${item.nombreApellidos}`); setShowEmployeeSuggestions(false); }}
              className="block w-full px-3 py-2 text-left text-sm text-metro-text hover:bg-metro-red/10"><strong>{item.empleado}</strong> · {item.nombreApellidos}</button>)}
          </div>}
          {employee && <p className="mt-1 text-xs font-semibold text-metro-text">Seleccionado: {employee.nombreApellidos} ({employee.empleado})</p>}
        </div>
        {employee && <p className="text-xs text-metro-muted">Correo de Plantilla: {employee.email || 'No disponible'}</p>}
        <label className="block text-xs font-semibold text-metro-text">Actividad externa
          <textarea required value={activity} onChange={(event) => setActivity(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-metro-border bg-metro-panel p-2 text-sm text-metro-text" placeholder="Descripción de la actividad solicitada"/>
        </label>
        <div className="flex flex-wrap items-end gap-4">
          <label className="text-xs font-semibold text-metro-text">Fecha de solicitud<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-1 block rounded-lg border border-metro-border bg-metro-panel p-2 text-sm"/></label>
          <label className="flex items-center gap-2 text-xs text-metro-text"><input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)}/> Actividad remunerada</label>
          <button disabled={busy} type="submit" className="rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Guardar pendiente</button>
        </div>
      </form>}
      {message && <p role="status" className="mb-3 rounded-lg border border-metro-border bg-metro-surface p-2 text-xs text-metro-text">{message}</p>}
      <p className="my-2 text-xs text-metro-muted" aria-live="polite">{visible.length} de {records.length} solicitudes visibles. Actualizar Excel regenera el espejo completo, independientemente de los filtros.</p>
      {record && <article aria-label="Detalle de solicitud" className="rounded-lg border border-metro-border bg-metro-surface p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><div className="font-semibold text-metro-text">{record.nombre} <span className="text-xs font-normal text-metro-muted">({record.empleado})</span></div><div className="mt-1 whitespace-pre-wrap text-sm text-metro-text">{record.actividad}</div><div className="mt-1 text-xs text-metro-muted">Solicitud: {record.fechaSolicitud} · {record.remunerada ? 'Remunerada' : 'No remunerada'}</div></div>
            <span className="rounded-md border border-metro-border px-2 py-1 text-xs font-semibold text-metro-text">{label(record.estado)}</span>
          </div>
          {!visible.some((item) => item.id === record.id) && <p className="mt-2 text-xs text-metro-muted">La solicitud seleccionada queda fuera del filtro actual. Su detalle permanece disponible.</p>}
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <ActionButton variant="edit" disabled={busy} onClick={() => startEdit(record)}>Editar</ActionButton>
            <ActionButton variant="delete" disabled={busy} onClick={() => void requestDelete(record)}>Eliminar</ActionButton>
            <ActionButton variant="secondary" onClick={() => setSelectedRecordId(null)}>Cerrar detalle</ActionButton>
          </div>
          {record.observacionesRrll?.trim() && <p className="mt-2 whitespace-pre-wrap text-xs text-metro-muted"><strong>RRLL:</strong> {record.observacionesRrll}</p>}
           {record.estado === 'pendiente' ? <div className="mt-3 flex flex-wrap gap-2">
            <button disabled={busy} onClick={() => { setResolution({ record, estado: 'propuesta' }); setReason(''); }} className="rounded-lg border border-emerald-600 px-3 py-1.5 text-xs font-semibold text-emerald-400 disabled:opacity-50">Elevar al Comité de Dirección</button>
            <button disabled={busy} onClick={() => { setResolution({ record, estado: 'rechazada_rrll' }); setReason(''); }} className="rounded-lg border border-red-600 px-3 py-1.5 text-xs font-semibold text-red-400 disabled:opacity-50">Rechazar RRLL</button>
          </div> : record.estado === 'propuesta' ? <div className="mt-3 flex flex-wrap gap-2"><button disabled={busy} onClick={() => { setResolution({ record, estado: 'autorizada' }); setReason(''); }} className="rounded-lg border border-emerald-600 px-3 py-1.5 text-xs font-semibold text-emerald-400 disabled:opacity-50">Comité de Dirección: aprobar</button><button disabled={busy} onClick={() => { setResolution({ record, estado: 'denegada' }); setReason(''); }} className="rounded-lg border border-red-600 px-3 py-1.5 text-xs font-semibold text-red-400 disabled:opacity-50">Comité de Dirección: denegar</button></div> : <div className="mt-3 flex flex-wrap items-center gap-2">
            {(record.observacionesResolucion || record.motivoDenegacion) && <p className="w-full whitespace-pre-wrap text-xs text-metro-muted">{record.estado === 'denegada' ? 'Motivo' : 'Observaciones'}: {record.observacionesResolucion || record.motivoDenegacion}</p>}
            <p className="w-full text-xs text-metro-muted">Destinatario: {employees.find((person) => person.empleado === record.empleado && !person.deletedAt)?.email?.trim() || record.email?.trim() || 'Sin correo disponible (completar en Outlook)'}</p>
            <span className="text-xs text-metro-muted">Comunicación: {record.comunicacion === 'confirmada' ? 'Envío confirmado' : record.comunicacion === 'borrador' ? 'Borrador preparado' : 'Pendiente'}</span>
            <button type="button" disabled={busy} onClick={() => void openDraft(record)} className="inline-flex items-center gap-1 rounded-lg border border-metro-border px-3 py-1.5 text-xs font-semibold text-metro-text disabled:opacity-50"><Mail size={14}/> {busy && outlookStatus?.recordId === record.id ? 'Abriendo Outlook…' : 'Preparar correo en Outlook'}</button>
            {outlookStatus?.recordId === record.id && <p role="status" aria-live="polite" className="w-full text-xs text-metro-text">{outlookStatus.text}</p>}
            {record.comunicacion !== 'confirmada' && <button disabled={busy} onClick={() => void act(() => setComunicacion(record.id, 'confirmada'))} className="rounded-lg border border-metro-border px-3 py-1.5 text-xs text-metro-text disabled:opacity-50">Confirmar envío manualmente</button>}
          </div>}
        </article>}
      <DataTable
        ariaLabel="Solicitudes de actividades externas"
        columns={columns}
        rows={visible}
        getRowId={(item) => item.id}
        sort={preferences.sort}
        onSortChange={setSort}
        columnWidths={preferences.columnWidths}
        onColumnWidthChange={setColumnWidth}
        columnOrder={preferences.columnOrder}
        onColumnOrderChange={setColumnOrder}
        onResetColumnWidths={resetColumnWidths}
        emptyMessage="No hay solicitudes para los filtros seleccionados."
        onRowClick={selectRecord}
        rowClassName={(item) => selectedRecordId === item.id ? 'bg-metro-red/10' : ''}
        preserveScrollOnRowsChange
        stickyActionColumn
        maxHeightClassName="max-h-[55vh]"
      />
    </div>
    {editing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation">
      <form role="dialog" aria-modal="true" aria-label="Editar actividad externa" className="w-full max-w-lg space-y-3 rounded-xl border border-metro-border bg-metro-panel p-5 text-metro-text" onSubmit={(event) => {
        event.preventDefault();
        void act(() => update(editing.id, {
          empleado: editing.empleado, nombre: editing.nombre, email: editing.email,
          actividad: editActivity, fechaSolicitud: editDate, remunerada: editPaid,
        }, editRrllNotes), () => setEditing(null));
      }}>
        <h3 className="font-bold">Editar actividad externa</h3>
        <p className="text-xs text-metro-muted">{editing.nombre} · Nº {editing.empleado} · {label(editing.estado)}</p>
        <label className="block text-xs font-semibold">Actividad externa
          <textarea required value={editActivity} onChange={(event) => setEditActivity(event.target.value)} rows={4} className="mt-1 w-full rounded-lg border border-metro-border bg-metro-surface p-2 text-sm text-metro-text"/>
        </label>
        <label className="block text-xs font-semibold">Fecha de solicitud
          <input required type="date" value={editDate} onChange={(event) => setEditDate(event.target.value)} className="mt-1 block rounded-lg border border-metro-border bg-metro-surface p-2 text-sm text-metro-text"/>
        </label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={editPaid} onChange={(event) => setEditPaid(event.target.checked)}/> Actividad remunerada</label>
        <label className="block text-xs font-semibold">Observaciones de RRLL
          <textarea value={editRrllNotes} onChange={(event) => setEditRrllNotes(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-metro-border bg-metro-surface p-2 text-sm text-metro-text"/>
        </label>
        <p className="text-xs text-metro-muted">Se conservan la resolución del Comité de Dirección, sus observaciones y el estado de comunicación. Si ya se comunicó, revisa si procede enviar una actualización.</p>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => setEditing(null)} className="rounded-lg border border-metro-border px-3 py-2 text-xs">Cancelar</button>
          <button type="submit" disabled={busy || !editActivity.trim() || !editDate} className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Guardar cambios</button>
        </div>
      </form>
    </div>}
    {dialogNode}
    {resolution && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Resolver solicitud" className="w-full max-w-lg space-y-3 rounded-xl border border-metro-border bg-metro-panel p-5 text-metro-text">
        <h3 className="font-bold">{resolution.estado === 'propuesta' ? 'Elevar al Comité de Dirección' : resolution.estado === 'rechazada_rrll' ? 'Rechazar en RRLL' : resolution.estado === 'autorizada' ? 'Aprobar en Comité de Dirección' : 'Denegar en Comité de Dirección'} solicitud de {resolution.record.nombre}</h3>
        <p className="text-xs text-metro-muted">{resolution.estado === 'propuesta' ? 'Puedes añadir observaciones de RRLL.' : resolution.estado === 'autorizada' ? 'Puedes indicar observaciones internas de aprobación.' : 'Indica el motivo del rechazo o denegación.'} Las observaciones quedarán en el registro; el borrador favorable utiliza el texto predefinido y se abre después desde «Preparar correo en Outlook».</p>
        <label htmlFor="actividad-resolution-notes" className="block text-xs font-semibold">Observaciones {(resolution.estado === 'denegada' || resolution.estado === 'rechazada_rrll') ? '(obligatorias)' : '(opcionales)'}</label>
        <textarea id="actividad-resolution-notes" autoFocus value={reason} onChange={(event) => setReason(event.target.value)} rows={4} className="w-full rounded-lg border border-metro-border bg-metro-surface p-2 text-sm"/>
        <div className="flex justify-end gap-2"><button type="button" onClick={() => setResolution(null)} className="rounded-lg border border-metro-border px-3 py-2 text-xs">Cancelar</button>
          <button type="button" disabled={busy || ((resolution.estado === 'denegada' || resolution.estado === 'rechazada_rrll') && !reason.trim())} onClick={() => void act(() => resolve(resolution.record.id, resolution.estado, reason), () => setResolution(null))} className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{resolution.estado === 'propuesta' ? 'Elevar al Comité de Dirección' : resolution.estado === 'rechazada_rrll' ? 'Confirmar rechazo RRLL' : resolution.estado === 'autorizada' ? 'Confirmar aprobación Comité de Dirección' : 'Confirmar denegación Comité de Dirección'}</button>
        </div>
      </div>
    </div>}
  </section>;
}
