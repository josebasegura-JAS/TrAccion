import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sortDataTableRows } from '../shared/table/tableSorting';
import { useTableViewPreferences } from '../shared/table/useTableViewPreferences';
import { TeletrabajoEditor } from './TeletrabajoEditor';
import { getTeletrabajoModalidad, getTeletrabajoOrdinaryDeadline, isTeletrabajoOrdinaryAdmissionClosed } from '../features/teletrabajo/domain/modalidadTramitacion';
import { filterSolicitudesByTeletrabajoModalidad, type TeletrabajoOrdinaryClosure } from '../features/teletrabajo/domain/cierreOrdinario';
import { loadTeletrabajoOrdinaryClosure, registerTeletrabajoOrdinaryClosure } from '../features/teletrabajo/store/teletrabajoClosureRepository';
import { TeletrabajoFiltersBar } from '../features/teletrabajo/components/TeletrabajoFiltersBar';
import { TeletrabajoPageHeader } from '../features/teletrabajo/components/TeletrabajoPageHeader';
import { TeletrabajoWorkflow } from '../features/teletrabajo/components/TeletrabajoWorkflow';
import { TeletrabajoStatusMessages } from '../features/teletrabajo/components/TeletrabajoStatusMessages';
import { TeletrabajoIncidentSummaryBar } from '../features/teletrabajo/components/TeletrabajoIncidentSummaryBar';
import { TeletrabajoModalidadSelector } from '../features/teletrabajo/components/TeletrabajoModalidadSelector';
import { TeletrabajoPeriodoModal } from '../features/teletrabajo/components/TeletrabajoPeriodoModal';
import {
  TeletrabajoEncuestaImportModal,
  type PendingEncuestaImport,
} from '../features/teletrabajo/components/TeletrabajoEncuestaImportModal';
import { TeletrabajoHistoricoImportModal } from '../features/teletrabajo/components/TeletrabajoHistoricoImportModal';
import {
  TeletrabajoHistoricoSection,
  TeletrabajoMainTableSection,
} from '../features/teletrabajo/components/TeletrabajoTableSections';
import {
  buildTeletrabajoTableColumns,
  type TeletrabajoIncidentTooltipState,
} from '../features/teletrabajo/components/teletrabajoTableColumns';
import {
  defaultTeletrabajoTablePreferences,
  TELETRABAJO_TABLE_STORAGE_KEY,
  teletrabajoTableColumnIds,
  type TeletrabajoTableColumnId,
} from '../features/teletrabajo/components/teletrabajoTableConfig';
import { TeletrabajoGruposCoberturaModal } from './TeletrabajoGruposCoberturaModal';
import { TeletrabajoPuestosModal } from './TeletrabajoPuestosModal';
import { normalizeJobPosition } from '../features/plantilla/domain/jobPositionTranslation';
import type { Employee } from '../features/plantilla/domain/employee';
import { useEmployeeStore } from '../features/plantilla/store/useEmployeeStore';
import { filterTeletrabajoSolicitudes } from '../features/teletrabajo/domain/filters';
import { buildGruposCoberturaByIdMap } from '../features/teletrabajo/domain/gruposCobertura';
import {
  buildPuestosByKey,
  buildSolicitudesByPeriodoPuestoCount,
} from '../features/teletrabajo/domain/semaforo';
import {
  getTeletrabajoIncidentMeta,
  matchesIncidentFilter,
  TELETRABAJO_INCIDENT_FILTER_LABELS,
  type TeletrabajoIncidentFilter,
} from '../features/teletrabajo/domain/incidentView';
import { type TeletrabajoSolicitud } from '../features/teletrabajo/domain/solicitud';
import { resolveTeletrabajoTipoSolicitud } from '../features/teletrabajo/domain/tipoSolicitud';

import { useConfiguracionStore } from '../features/configuracion/store/useConfiguracionStore';
import { saveDocxWithDialog } from '../features/teletrabajo/domain/download';
import { exportTeletrabajoDireccionToExcel } from '../features/teletrabajo/domain/exportDireccion';
import { buildTeletrabajoExtraordinariaDireccionReport, getDefaultTeletrabajoDireccionExportScope, selectTeletrabajoDireccionExportRows, type TeletrabajoDireccionExportScope } from '../features/teletrabajo/domain/exportDireccionScope';
import { generateTeletrabajoWord } from '../features/teletrabajo/domain/word';
import {
  applyPlantillaDataToTeletrabajoSolicitudes,
  findActiveEmployeeByEmpleado,
} from '../features/teletrabajo/domain/plantillaData';
import { useTeletrabajoStore } from '../features/teletrabajo/store/useTeletrabajoStore';
import { buildFilterLabel } from '../shared/export/filterLabel';
import { buildStableExportFilename, openWorkbookInExcel } from '../shared/export/tableExport';
import { ActiveFilterChips, type ActiveFilterChip } from '../shared/filters/ActiveFilterChips';
import { useAppDialog } from '../hooks/useAppDialog';
import {
  buildImportSummaryMessage,
  persistStoredPuestoAliases,
  readStoredPuestoAliases,
  suggestNextPeriodo,
  uniqueSorted,
} from '../features/teletrabajo/components/teletrabajoPageUtils';

export function TeletrabajoPage({
  initialSolicitudId = null,
  navigationNonce,
}: {
  initialSolicitudId?: string | null;
  navigationNonce?: number;
} = {}) {
  const {
    cancelImportHistorico,
    confirmImportHistorico,
    createPeriodo,
    filters,
    gruposCobertura,
    importEncuesta,
    load,
    pendingHistoricoImport,
    previewImportHistorico,
    puestosTeletrabajo,
    removeWithConcurrencyCheck,
    selectSolicitud,
    setFilter,
    solicitudes,
  } = useTeletrabajoStore();
  const { alert, dialogNode } = useAppDialog();
  const employees = useEmployeeStore((state) => state.employees);
  const isEmployeesLoading = useEmployeeStore((state) => state.isLoading);
  const loadEmployees = useEmployeeStore((state) => state.load);
  const jobPositionTranslations = useEmployeeStore((state) => state.jobPositionTranslations);
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [isPeriodoModalOpen, setIsPeriodoModalOpen] = useState(false);
  const [modalidadTab, setModalidadTab] = useState<'ordinaria' | 'extraordinaria' | 'sin_clasificar'>(() => {
    const month = new Date().getMonth();
    return month >= 7 ? 'extraordinaria' : 'ordinaria';
  });
  const [ordinaryClosure, setOrdinaryClosure] = useState<TeletrabajoOrdinaryClosure | null>(null);
  const [closureLoading, setClosureLoading] = useState(false);
  const [closureStatus, setClosureStatus] = useState('');
  const [direccionExportScope, setDireccionExportScope] = useState<TeletrabajoDireccionExportScope>(() => getDefaultTeletrabajoDireccionExportScope(modalidadTab));
  const [newPeriodoName, setNewPeriodoName] = useState('');
  const [sourcePeriodo, setSourcePeriodo] = useState('');
  const [copyFromPreviousPeriodo, setCopyFromPreviousPeriodo] = useState(true);
  const [periodoStatus, setPeriodoStatus] = useState('');
  const [editingSolicitudId, setEditingSolicitudId] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<string>('');
  const [pendingEncuestaImport, setPendingEncuestaImport] = useState<PendingEncuestaImport | null>(
    null,
  );
  const [isPuestosModalOpen, setIsPuestosModalOpen] = useState(false);
  const [isGruposCoberturaModalOpen, setIsGruposCoberturaModalOpen] = useState(false);
  const [wordStatus, setWordStatus] = useState<string>('');
  const [generatingWordId, setGeneratingWordId] = useState<string | null>(null);
  const rutaPlantillaTeletrabajo = useConfiguracionStore((state) => state.rutaPlantillaTeletrabajo);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const historicoFileInputRef = useRef<HTMLInputElement>(null);
  const [isHistoricoOpen, setIsHistoricoOpen] = useState(false);
  const [openHistoricoPeriodos, setOpenHistoricoPeriodos] = useState<Record<string, boolean>>({});
  const processedNavigationNonceRef = useRef<number | null>(null);
  const [incidentFilter, setIncidentFilter] = useState<TeletrabajoIncidentFilter>('');
  const [showWorkflow, setShowWorkflow] = useState(initialSolicitudId ? false : true);
  const [incidentTooltip, setIncidentTooltip] = useState<TeletrabajoIncidentTooltipState | null>(
    null,
  );

  useEffect(() => {
    load();
    loadEmployees();
  }, [load, loadEmployees]);

  const masterPuestos = useMemo(
    () =>
      Array.from(
        new Map(
          jobPositionTranslations
            .map((translation) => translation.puestoCastellano.trim())
            .filter(Boolean)
            .map((puesto): [string, string] => [normalizeJobPosition(puesto), puesto]),
        ).values(),
      ).sort((first, second) =>
        first.localeCompare(second, 'es', { numeric: true, sensitivity: 'base' }),
      ),
    [jobPositionTranslations],
  );

  const masterPuestosByKey = useMemo(
    () =>
      new Map(
        masterPuestos.map((puesto): [string, string] => [normalizeJobPosition(puesto), puesto]),
      ),
    [masterPuestos],
  );

  const handleGenerateWord = useCallback(
    async (solicitud: TeletrabajoSolicitud) => {
      if (solicitud.estado !== 'aprobada' || generatingWordId) {
        return;
      }

      const employee = findActiveEmployeeByEmpleado(employees, solicitud.empleado);

      setGeneratingWordId(solicitud.id);
      setWordStatus('');

      try {
        const result = await generateTeletrabajoWord(
          solicitud,
          employee,
          rutaPlantillaTeletrabajo,
          jobPositionTranslations,
        );
        await saveDocxWithDialog(result.blob, result.fileName);
        setWordStatus(`Word generado: ${result.detectedMarkers.length} marcadores sustituidos.`);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'No se ha podido generar el Word.';
        setWordStatus(message);
      } finally {
        setGeneratingWordId(null);
      }
    },
    [employees, generatingWordId, jobPositionTranslations, rutaPlantillaTeletrabajo],
  );

  const solicitudesWithPlantillaData = useMemo(() => {
    const withPlantillaData = applyPlantillaDataToTeletrabajoSolicitudes(solicitudes, employees);
    return withPlantillaData.map((solicitud) => ({
      ...solicitud,
      tipoSolicitud: resolveTeletrabajoTipoSolicitud(solicitud, withPlantillaData, {
        excludeSolicitudId: solicitud.id,
      }),
    }));
  }, [employees, solicitudes]);
  const visibleSolicitudes = useMemo(
    () => solicitudesWithPlantillaData.filter((solicitud) => !solicitud.deletedAt),
    [solicitudesWithPlantillaData],
  );
  const puestosByKey = useMemo(() => buildPuestosByKey(puestosTeletrabajo), [puestosTeletrabajo]);
  const gruposByIdMap = useMemo(
    () => buildGruposCoberturaByIdMap(gruposCobertura),
    [gruposCobertura],
  );
  const employeesByEmpleado = useMemo(
    () =>
      new Map(
        employees
          .filter((employee) => !employee.deletedAt)
          .map((employee): [string, Employee] => [employee.empleado.trim(), employee]),
      ),
    [employees],
  );
  const solicitudesByPuestoCount = useMemo(
    () => buildSolicitudesByPeriodoPuestoCount(solicitudesWithPlantillaData, puestosByKey),
    [solicitudesWithPlantillaData, puestosByKey],
  );
  const periodos = useMemo(
    () => uniqueSorted(visibleSolicitudes.map((solicitud) => solicitud.periodo)).reverse(),
    [visibleSolicitudes],
  );

  const currentPeriodo = periodos[0] ?? '';
  const mainPeriodo = filters.periodo || currentPeriodo;
  useEffect(() => {
    let cancelled = false;
    setOrdinaryClosure(null);
    setClosureStatus('');
    if (!mainPeriodo) return;
    void loadTeletrabajoOrdinaryClosure(mainPeriodo)
      .then((snapshot) => { if (!cancelled) setOrdinaryClosure(snapshot); })
      .catch((error: unknown) => {
        if (!cancelled) setClosureStatus(error instanceof Error ? error.message : 'No se pudo consultar el cierre compartido.');
      });
    return () => { cancelled = true; };
  }, [mainPeriodo]);
  const handleRegisterOrdinaryClosure = async () => {
    if (!mainPeriodo || closureLoading) return;
    setClosureLoading(true);
    setClosureStatus('');
    try {
      const registered = await registerTeletrabajoOrdinaryClosure(mainPeriodo);
      setOrdinaryClosure(registered);
      setClosureStatus('Fotografía de cierre registrada correctamente en la base compartida.');
    } catch (error) {
      setClosureStatus(error instanceof Error ? error.message : 'No se pudo registrar el cierre.');
      try {
        const actual = await loadTeletrabajoOrdinaryClosure(mainPeriodo);
        setOrdinaryClosure(actual);
      } catch { /* Se conserva el error original y no se crea un cierre local. */ }
    } finally {
      setClosureLoading(false);
    }
  };
  const mainFilters = useMemo(() => ({ ...filters, periodo: mainPeriodo }), [filters, mainPeriodo]);
  const periodFilteredSolicitudes = useMemo(
    () => filterTeletrabajoSolicitudes(solicitudesWithPlantillaData, mainFilters),
    [mainFilters, solicitudesWithPlantillaData],
  );
  const periodRows = useMemo(
    () => visibleSolicitudes.filter((solicitud) => solicitud.periodo === mainPeriodo),
    [mainPeriodo, visibleSolicitudes],
  );
  const baseFilteredSolicitudes = useMemo(
    () => filterSolicitudesByTeletrabajoModalidad(periodFilteredSolicitudes, modalidadTab),
    [periodFilteredSolicitudes, modalidadTab],
  );
  const filteredSolicitudes = useMemo(
    () =>
      baseFilteredSolicitudes.filter((solicitud) =>
        matchesIncidentFilter(
          solicitud,
          incidentFilter,
          puestosByKey,
          solicitudesByPuestoCount,
          employeesByEmpleado,
          gruposByIdMap,
        ),
      ),
    [
      baseFilteredSolicitudes,
      employeesByEmpleado,
      gruposByIdMap,
      incidentFilter,
      puestosByKey,
      solicitudesByPuestoCount,
    ],
  );
  const incidentStats = useMemo(() => {
    const initial = {
      total: baseFilteredSolicitudes.length,
      unresolved: 0,
      deniedOrWithdrawn: 0,
      conflicts: 0,
      blocked: 0,
      reviewedPending: 0,
      notReviewed: 0,
      readyToApprove: 0,
    };

    return baseFilteredSolicitudes.reduce((stats, solicitud) => {
      if (solicitud.estado === 'pendiente' || solicitud.estado === 'analizada') stats.unresolved += 1;
      if (solicitud.estado === 'denegada' || solicitud.estado === 'desistida') stats.deniedOrWithdrawn += 1;
      const meta = getTeletrabajoIncidentMeta(
        solicitud,
        puestosByKey,
        solicitudesByPuestoCount,
        employeesByEmpleado,
        gruposByIdMap,
      );

      if (meta.status !== 'ok') {
        stats.conflicts += 1;
      }
      if (meta.status === 'blocked') {
        stats.blocked += 1;
      }
      if (meta.isReviewedPending) {
        stats.reviewedPending += 1;
      }
      if (!solicitud.revisado) {
        stats.notReviewed += 1;
      }
      if (meta.isReadyToApprove) {
        stats.readyToApprove += 1;
      }

      return stats;
    }, initial);
  }, [
    baseFilteredSolicitudes,
    employeesByEmpleado,
    gruposByIdMap,
    puestosByKey,
    solicitudesByPuestoCount,
  ]);
  const workflowRows = useMemo(
    () => filterSolicitudesByTeletrabajoModalidad(periodRows, modalidadTab),
    [periodRows, modalidadTab],
  );
  const workflowStats = useMemo(
    () => ({
      total: workflowRows.length,
      nuevas: workflowRows.filter((solicitud) => solicitud.tipoSolicitud === 'nueva').length,
      pendientes: workflowRows.filter((solicitud) => solicitud.estado === 'pendiente').length,
      analizadas: workflowRows.filter((solicitud) => solicitud.estado === 'analizada').length,
      aprobadas: workflowRows.filter((solicitud) => solicitud.estado === 'aprobada').length,
      denegadas: workflowRows.filter((solicitud) => solicitud.estado === 'denegada').length,
      desistidas: workflowRows.filter((solicitud) => solicitud.estado === 'desistida').length,
    }),
    [workflowRows],
  );
  const workflowIncidentStats = useMemo(
    () =>
      workflowRows.reduce(
        (stats, solicitud) => {
          const meta = getTeletrabajoIncidentMeta(
            solicitud,
            puestosByKey,
            solicitudesByPuestoCount,
            employeesByEmpleado,
            gruposByIdMap,
          );
          if (meta.status !== 'ok') stats.conflicts += 1;
          if (meta.status === 'blocked') stats.blocked += 1;
          return stats;
        },
        { conflicts: 0, blocked: 0 },
      ),
    [employeesByEmpleado, gruposByIdMap, puestosByKey, solicitudesByPuestoCount, workflowRows],
  );

  const historicoSolicitudes = useMemo(() => {
    const historicalRows = solicitudesWithPlantillaData.filter(
      (solicitud) => !solicitud.deletedAt && solicitud.periodo !== currentPeriodo && solicitud.periodo !== mainPeriodo,
    );

    return filterTeletrabajoSolicitudes(historicalRows, { ...filters, periodo: '' }).filter(
      (solicitud) =>
        matchesIncidentFilter(
          solicitud,
          incidentFilter,
          puestosByKey,
          solicitudesByPuestoCount,
          employeesByEmpleado,
          gruposByIdMap,
        ),
    );
  }, [
    currentPeriodo,
    mainPeriodo,
    employeesByEmpleado,
    filters,
    gruposByIdMap,
    incidentFilter,
    puestosByKey,
    solicitudesByPuestoCount,
    solicitudesWithPlantillaData,
  ]);
  const {
    preferences,
    setSort,
    setColumnWidth,
    setColumnOrder,
    resetColumnWidths,
    resetPreferences,
  } = useTableViewPreferences<TeletrabajoTableColumnId>({
    storageKey: TELETRABAJO_TABLE_STORAGE_KEY,
    defaultPreferences: defaultTeletrabajoTablePreferences,
    validColumnIds: teletrabajoTableColumnIds,
  });

  const teletrabajoTableColumns = useMemo(
    () =>
      buildTeletrabajoTableColumns({
        alert,
        employeesByEmpleado,
        generatingWordId,
        gruposByIdMap,
        handleGenerateWord,
        puestosByKey,
        removeWithConcurrencyCheck,
        setIncidentTooltip,
        solicitudesByPuestoCount,
      }),
    [
      alert,
      employeesByEmpleado,
      generatingWordId,
      gruposByIdMap,
      handleGenerateWord,
      puestosByKey,
      removeWithConcurrencyCheck,
      solicitudesByPuestoCount,
    ],
  );

  const sortedSolicitudes = useMemo(
    () => sortDataTableRows(filteredSolicitudes, teletrabajoTableColumns, preferences.sort),
    [filteredSolicitudes, preferences.sort, teletrabajoTableColumns],
  );
  const historicoGroups = useMemo(() => {
    const grouped = new Map<string, TeletrabajoSolicitud[]>();
    historicoSolicitudes.forEach((solicitud) => {
      const periodo = solicitud.periodo || 'Sin periodo';
      grouped.set(periodo, [...(grouped.get(periodo) ?? []), solicitud]);
    });

    return Array.from(grouped.entries())
      .sort(([first], [second]) =>
        second.localeCompare(first, 'es', { numeric: true, sensitivity: 'base' }),
      )
      .map(([periodo, rows]) => ({
        periodo,
        rows: sortDataTableRows(rows, teletrabajoTableColumns, preferences.sort),
      }));
  }, [historicoSolicitudes, preferences.sort, teletrabajoTableColumns]);

  const editorSolicitud =
    editorMode === 'edit'
      ? (visibleSolicitudes.find((solicitud) => solicitud.id === editingSolicitudId) ?? null)
      : null;

  const teletrabajoFilterLabel = buildFilterLabel([
    ['Búsqueda', filters.search],
    ['Estado', filters.estado],
    ['Tipo', filters.tipoSolicitud],
    ['Tramitación', modalidadTab === 'ordinaria' ? 'Ordinaria' : modalidadTab === 'extraordinaria' ? 'Extraordinaria' : 'Sin clasificar'],
    ['Periodo', mainPeriodo],
    ['Incidencias', incidentFilter ? TELETRABAJO_INCIDENT_FILTER_LABELS[incidentFilter] : ''],
  ]);
  const activeFilterChips: ActiveFilterChip[] = [
    filters.search.trim()
      ? {
          key: 'search',
          label: 'Búsqueda',
          value: filters.search.trim(),
          onClear: () => setFilter('search', ''),
        }
      : null,
    filters.estado
      ? {
          key: 'estado',
          label: 'Estado',
          value: filters.estado,
          onClear: () => setFilter('estado', ''),
        }
      : null,
    filters.tipoSolicitud
      ? {
          key: 'tipoSolicitud',
          label: 'Tipo',
          value: filters.tipoSolicitud,
          onClear: () => setFilter('tipoSolicitud', ''),
        }
      : null,
    filters.periodo
      ? {
          key: 'periodo',
          label: 'Periodo',
          value: filters.periodo,
          onClear: () => setFilter('periodo', ''),
        }
      : null,
    incidentFilter
      ? {
          key: 'incidentFilter',
          label: 'Incidencias',
          value: TELETRABAJO_INCIDENT_FILTER_LABELS[incidentFilter],
          onClear: () => setIncidentFilter(''),
        }
      : null,
  ].filter((filter): filter is ActiveFilterChip => filter !== null);

  const clearActiveFilters = () => {
    setIncidentFilter('');
    setFilter('search', '');
    setFilter('estado', '');
    setFilter('tipoSolicitud', '');
  };

  const openPeriodoModal = () => {
    const defaultSourcePeriodo = filters.periodo || periodos[0] || '';
    setNewPeriodoName(suggestNextPeriodo(periodos));
    setSourcePeriodo(defaultSourcePeriodo);
    setCopyFromPreviousPeriodo(Boolean(defaultSourcePeriodo));
    setPeriodoStatus('');
    setIsPeriodoModalOpen(true);
  };

  const handleCreatePeriodo = async () => {
    const result = await createPeriodo({
      periodo: newPeriodoName,
      sourcePeriodo,
      copyFromPrevious: copyFromPreviousPeriodo,
    });
    setPeriodoStatus(result.message);
    if (result.ok) {
      setIsPeriodoModalOpen(false);
      setImportSummary(result.message);
    }
  };

  const handleExportDireccion = useCallback(async () => {
    try {
      const fullExtraordinaryReport = direccionExportScope === 'extraordinaria'
        ? buildTeletrabajoExtraordinariaDireccionReport(
          visibleSolicitudes.filter((solicitud) => solicitud.periodo === mainPeriodo),
        )
        : null;
      const exportRows = fullExtraordinaryReport?.rows ?? selectTeletrabajoDireccionExportRows(
        visibleSolicitudes.filter((solicitud) => solicitud.periodo === mainPeriodo),
        sortedSolicitudes,
        direccionExportScope,
      );
      if (exportRows.length === 0) {
        setWordStatus('No hay solicitudes para el alcance elegido en el periodo seleccionado.');
        return;
      }
      await exportTeletrabajoDireccionToExcel({
        rows: exportRows,
        employees,
        puestosTeletrabajo,
        gruposCobertura,
        solicitudesForAssessment: solicitudesWithPlantillaData,
        periodo: fullExtraordinaryReport ? mainPeriodo : filters.periodo,
        extraordinarySummary: fullExtraordinaryReport
          ? { nuevasCount: fullExtraordinaryReport.nuevasCount, aprobadasCount: fullExtraordinaryReport.aprobadasCount }
          : undefined,
      });
      setWordStatus('Excel Dirección generado y abierto correctamente.');
    } catch (error) {
      setWordStatus(
        error instanceof Error
          ? `No se pudo generar el Excel Dirección: ${error.message}`
          : 'No se pudo generar el Excel Dirección.',
      );
    }
  }, [
    direccionExportScope,
    visibleSolicitudes,
    mainPeriodo,
    employees,
    filters.periodo,
    gruposCobertura,
    puestosTeletrabajo,
    solicitudesWithPlantillaData,
    sortedSolicitudes,
  ]);

  const openEditor = (solicitud: TeletrabajoSolicitud) => {
    selectSolicitud(solicitud.id);
    setEditingSolicitudId(solicitud.id);
    setEditorMode('edit');
  };

  const openCreateEditor = () => {
    setEditingSolicitudId(null);
    setEditorMode('create');
  };

  const closeEditor = () => {
    setEditorMode(null);
    setEditingSolicitudId(null);
  };

  useEffect(() => {
    if (!initialSolicitudId || navigationNonce === undefined) {
      return;
    }

    if (processedNavigationNonceRef.current === navigationNonce) {
      return;
    }

    const targetSolicitud = visibleSolicitudes.find(
      (solicitud) => solicitud.id === initialSolicitudId,
    );
    if (!targetSolicitud) {
      return;
    }

    selectSolicitud(targetSolicitud.id);
    setEditingSolicitudId(targetSolicitud.id);
    const modalidad = getTeletrabajoModalidad(targetSolicitud);
    setFilter('periodo', targetSolicitud.periodo);
    setFilter('search', '');
    setFilter('estado', '');
    setFilter('tipoSolicitud', '');
    setIncidentFilter('');
    setModalidadTab(modalidad);
    setDireccionExportScope(getDefaultTeletrabajoDireccionExportScope(modalidad));
    setShowWorkflow(false);
    setEditorMode('edit');
    processedNavigationNonceRef.current = navigationNonce;
  }, [initialSolicitudId, navigationNonce, selectSolicitud, setFilter, visibleSolicitudes]);

  const handleImportEncuesta = async (file: File) => {
    try {
      setPendingEncuestaImport(null);

      if (jobPositionTranslations.length === 0) {
        setImportSummary(
          'No se pudo importar la encuesta: antes debes tener cargada la tabla de Traducción de puestos en Plantilla.',
        );
        return;
      }

      setImportSummary('Importando encuesta...');

      const result = await importEncuesta(file, employees, {
        jobPositionTranslations,
        puestoAliases: readStoredPuestoAliases(),
        defaultPeriodo: mainPeriodo || undefined,
      });

      if (result.diagnostics.unresolvedPuestos.length > 0) {
        setPendingEncuestaImport({
          file,
          unknownPuestos: result.diagnostics.unresolvedPuestos,
          mapping: {},
        });
        setImportSummary(
          `Importación pendiente: ${result.diagnostics.unresolvedPuestos.length} puesto${result.diagnostics.unresolvedPuestos.length === 1 ? '' : 's'} sin correspondencia. Asigna el puesto correcto para continuar.`,
        );
        return;
      }

      if (
        result.summary.imported === 0 &&
        result.summary.updated === 0 &&
        (result.summary.reactivated ?? 0) === 0
      ) {
        setImportSummary(
          `La importación terminó sin crear ni actualizar solicitudes: ${buildImportSummaryMessage({ ...result.summary, missingEmployees: result.diagnostics.missingEmployees })}. Revisa cabeceras, respuestas “Sí” y empleados de Plantilla.`,
        );
        return;
      }

      setImportSummary(
        `Importación completada correctamente: ${buildImportSummaryMessage({ ...result.summary, missingEmployees: result.diagnostics.missingEmployees })}.`,
      );
    } catch (error) {
      setPendingEncuestaImport(null);
      setImportSummary(
        error instanceof Error
          ? `No se pudo importar la encuesta: ${error.message}`
          : 'No se pudo importar la encuesta.',
      );
    }
  };

  const handleImportHistorico = async (file: File) => {
    try {
      setImportSummary('Analizando histórico de teletrabajo...');
      await previewImportHistorico(file, employees);
      setImportSummary('');
    } catch (error) {
      setImportSummary(
        error instanceof Error
          ? `No se pudo leer el histórico: ${error.message}`
          : 'No se pudo leer el histórico.',
      );
    }
  };

  const handleConfirmImportHistorico = async () => {
    try {
      setImportSummary('Importando histórico de teletrabajo...');
      const result = await confirmImportHistorico();
      setImportSummary(
        `Histórico ${result.periodo} importado correctamente: ${result.summary.imported} registros creados · ${result.summary.updated} actualizados · ${result.summary.unchanged} sin cambios · ${result.summary.denegados} denegados · ${result.summary.ignored} filas ignoradas.`,
      );
    } catch (error) {
      setImportSummary(
        error instanceof Error
          ? `No se pudo importar el histórico: ${error.message}`
          : 'No se pudo importar el histórico.',
      );
    }
  };

  const handleCancelImportHistorico = () => {
    cancelImportHistorico();
    setImportSummary('');
  };

  const handleResolvePendingEncuestaImport = async () => {
    if (!pendingEncuestaImport) {
      return;
    }

    const missing = pendingEncuestaImport.unknownPuestos.filter((puesto) => {
      const selected = pendingEncuestaImport.mapping[normalizeJobPosition(puesto)] ?? '';
      return !selected.trim() || !masterPuestosByKey.has(normalizeJobPosition(selected));
    });

    if (missing.length > 0) {
      setImportSummary(
        'Asigna un puesto válido a todos los puestos no reconocidos antes de continuar.',
      );
      return;
    }

    try {
      const aliases = readStoredPuestoAliases();
      pendingEncuestaImport.unknownPuestos.forEach((puesto) => {
        const selected = pendingEncuestaImport.mapping[normalizeJobPosition(puesto)] ?? '';
        if (selected.trim()) {
          aliases[normalizeJobPosition(puesto)] = selected.trim();
        }
      });
      persistStoredPuestoAliases(aliases);

      const result = await importEncuesta(pendingEncuestaImport.file, employees, {
        jobPositionTranslations,
        puestoAliases: aliases,
        defaultPeriodo: mainPeriodo || undefined,
      });

      if (result.diagnostics.unresolvedPuestos.length > 0) {
        setPendingEncuestaImport({
          file: pendingEncuestaImport.file,
          unknownPuestos: result.diagnostics.unresolvedPuestos,
          mapping: {},
        });
        setImportSummary(
          'Quedan puestos sin correspondencia. Revisa las asignaciones e inténtalo de nuevo.',
        );
        return;
      }

      if (
        result.summary.imported === 0 &&
        result.summary.updated === 0 &&
        (result.summary.reactivated ?? 0) === 0
      ) {
        setPendingEncuestaImport(null);
        setImportSummary(
          `La importación terminó sin crear ni actualizar solicitudes: ${buildImportSummaryMessage({ ...result.summary, missingEmployees: result.diagnostics.missingEmployees })}. Revisa cabeceras, respuestas “Sí” y empleados de Plantilla.`,
        );
        return;
      }

      setPendingEncuestaImport(null);
      setImportSummary(
        `Importación completada correctamente: ${buildImportSummaryMessage({ ...result.summary, missingEmployees: result.diagnostics.missingEmployees })}.`,
      );
    } catch (error) {
      setImportSummary(
        error instanceof Error
          ? `No se pudo completar la importación: ${error.message}`
          : 'No se pudo completar la importación.',
      );
    }
  };

  const handleGenerateSampleEncuestaExcel = async () => {
    try {
      const { default: ExcelJS } = await import('exceljs');
      const generatedAt = new Date();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'TrAccion';
      workbook.created = generatedAt;
      workbook.modified = generatedAt;

      const worksheet = workbook.addWorksheet('Encuesta', {
        views: [{ state: 'frozen', ySplit: 1 }],
      });

      worksheet.columns = [
        { header: 'Nº Empleado', key: 'empleado', width: 14 },
        { header: 'Nombre Apellidos', key: 'nombreApellidos', width: 32 },
        { header: 'Respuesta', key: 'respuesta', width: 14 },
        { header: 'Tipo solicitud', key: 'tipoSolicitud', width: 16 },
        { header: 'Días teletrabajo', key: 'diasTeletrabajo', width: 22 },
        { header: 'Periodo', key: 'periodo', width: 14 },
        { header: 'Fecha entrega ordenador', key: 'fechaOrdenador', width: 22 },
        { header: 'Fecha entrega cascos', key: 'fechaCascos', width: 20 },
        { header: 'Observaciones', key: 'observaciones', width: 44 },
      ];

      worksheet.getRow(1).font = { bold: true };
      worksheet.getRow(1).alignment = { horizontal: 'center', vertical: 'middle' };

      worksheet.addRow({
        empleado: '12345',
        nombreApellidos: 'Apellido1 Apellido2, Nombre',
        respuesta: 'Sí',
        tipoSolicitud: 'Nueva',
        diasTeletrabajo: 'Martes y jueves',
        periodo: mainPeriodo || '20XX-20XX',
        fechaOrdenador: '',
        fechaCascos: '',
        observaciones: 'Fila de ejemplo: sustituir o borrar antes de importar.',
      });

      const notesSheet = workbook.addWorksheet('Instrucciones');
      notesSheet.columns = [
        { header: 'Campo', width: 26 },
        { header: 'Uso', width: 82 },
      ];
      notesSheet.addRows([
        ['Nº Empleado', 'Obligatorio. Debe coincidir con un empleado existente en Plantilla.'],
        ['Nombre Apellidos', 'Opcional. Si no se informa, se usa el nombre de Plantilla.'],
        ['Respuesta', 'Obligatorio. Solo se importan las filas con "Sí"; el resto se ignoran.'],
        [
          'Tipo solicitud',
          'Opcional. "Nueva" o "Renovación" (si no contiene "nueva" se asume renovación).',
        ],
        ['Días teletrabajo', 'Opcional. Debe mencionar martes, miércoles y/o jueves.'],
        ['Periodo', 'Opcional. Si se deja vacío se usa el periodo por defecto de la campaña.'],
        ['Fecha entrega ordenador / Fecha entrega cascos', 'Opcionales.'],
        [
          'Observaciones',
          'Opcional. Texto libre; también se usa para detectar los días de teletrabajo.',
        ],
        [
          'Requisito previo',
          'Antes de importar debes tener cargada la tabla de Traducción de puestos en Plantilla.',
        ],
      ]);
      notesSheet.getRow(1).font = { bold: true };

      const buffer = await workbook.xlsx.writeBuffer();
      await openWorkbookInExcel(
        buffer,
        buildStableExportFilename('muestra-encuesta-teletrabajo', generatedAt),
      );
      setImportSummary('Excel de muestra generado.');
    } catch (sampleError) {
      setImportSummary(
        sampleError instanceof Error
          ? sampleError.message
          : 'No se ha podido generar el Excel de muestra.',
      );
    }
  };

  const handleGenerateSampleHistoricoExcel = async () => {
    try {
      const { default: ExcelJS } = await import('exceljs');
      const generatedAt = new Date();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'TrAccion';
      workbook.created = generatedAt;
      workbook.modified = generatedAt;

      const worksheet = workbook.addWorksheet('Historico', {
        views: [{ state: 'frozen', ySplit: 3 }],
      });

      worksheet.mergeCells('A1:K1');
      worksheet.getCell('A1').value = `Teletrabajo ${mainPeriodo || '20XX-20XX'}`;
      worksheet.getCell('A1').font = { bold: true };

      const parentHeaderRow = worksheet.getRow(2);
      parentHeaderRow.getCell(5).value = 'Días teletrabajo';
      worksheet.mergeCells('E2:G2');

      const headerRow = worksheet.getRow(3);
      headerRow.values = [
        'Nº Empleado',
        'Nombre',
        'Detalle',
        'Dirección',
        'Martes',
        'Miércoles',
        'Jueves',
        'Periodo 20XX-20XX',
        'Informe favorable',
        'Año anterior teletrabajado',
        'Observaciones',
      ];
      headerRow.font = { bold: true };

      worksheet.addRow([
        '12345',
        'Apellido1 Apellido2, Nombre',
        'Puesto organizativo',
        'Centro de trabajo',
        'X',
        '',
        'X',
        mainPeriodo || '20XX-20XX',
        'Sí',
        'Sí',
        'Fila de ejemplo: sustituir o borrar antes de importar.',
      ]);

      worksheet.columns.forEach((column) => {
        column.width = 20;
      });

      const notesSheet = workbook.addWorksheet('Instrucciones');
      notesSheet.columns = [
        { header: 'Campo', width: 26 },
        { header: 'Uso', width: 82 },
      ];
      notesSheet.addRows([
        [
          'Título',
          'Obligatorio. En algún texto del fichero debe aparecer el periodo, por ejemplo "20XX-20XX".',
        ],
        ['Nº Empleado', 'Obligatorio. Debe coincidir con un empleado existente en Plantilla.'],
        [
          'Nombre / Detalle / Dirección',
          'Opcionales. "Detalle" se usa como puesto y "Dirección" como residencia si Plantilla no los tiene.',
        ],
        [
          'Martes / Miércoles / Jueves',
          'Marcar con "X" o "Sí" los días de teletrabajo concedidos.',
        ],
        [
          'Periodo 20XX-20XX',
          'Opcional. Periodo concreto solicitado; se añade a las observaciones.',
        ],
        [
          'Informe favorable',
          '"No" o cualquier texto con "denegado" marca la solicitud como denegada; en otro caso se considera aprobada.',
        ],
        [
          'Año anterior teletrabajado',
          '"Sí" marca la solicitud como renovación; en otro caso se considera nueva.',
        ],
        ['Observaciones', 'Opcional. Texto libre.'],
        [
          'Estructura',
          'Se esperan dos filas de cabecera: una fila superior de agrupación y, justo debajo, la fila con los nombres de columna ("Nº Empleado", "Nombre", "Martes", "Miércoles", "Jueves" son obligatorias para localizarla).',
        ],
      ]);
      notesSheet.getRow(1).font = { bold: true };

      const buffer = await workbook.xlsx.writeBuffer();
      await openWorkbookInExcel(
        buffer,
        buildStableExportFilename('muestra-historico-teletrabajo', generatedAt),
      );
      setImportSummary('Excel de muestra generado.');
    } catch (sampleError) {
      setImportSummary(
        sampleError instanceof Error
          ? sampleError.message
          : 'No se ha podido generar el Excel de muestra.',
      );
    }
  };

  const changeModalidad = useCallback((value: typeof modalidadTab) => {
    setModalidadTab(value);
    setDireccionExportScope(getDefaultTeletrabajoDireccionExportScope(value));
  }, []);

  const openOperationalFiltered = useCallback(
    (options: { estado?: '' | 'pendiente' | 'analizada' | 'aprobada' | 'denegada' | 'desistida'; incident?: TeletrabajoIncidentFilter } = {}) => {
      setFilter('search', '');
      setFilter('tipoSolicitud', '');
      setFilter('estado', options.estado ?? '');
      setIncidentFilter(options.incident ?? '');
      setShowWorkflow(false);
    },
    [setFilter],
  );

  return (
    <section
      className="space-y-3"
      id="teletrabajo"
    >
      <TeletrabajoModalidadSelector modalidad={modalidadTab} rows={periodRows} onChange={changeModalidad} periodo={mainPeriodo} />
      {showWorkflow ? (
        <TeletrabajoWorkflow
          analizadas={workflowStats.analizadas}
          aprobadas={workflowStats.aprobadas}
          bloqueantes={workflowIncidentStats.blocked}
          denegadas={workflowStats.denegadas}
          desistidas={workflowStats.desistidas}
          gruposCount={gruposCobertura.length}
          incidencias={workflowIncidentStats.conflicts}
          nuevas={workflowStats.nuevas}
          onExportDireccion={() => void handleExportDireccion()}
          onOpenAprobadas={() => openOperationalFiltered({ estado: 'aprobada' })}
          onOpenDenegadas={() => openOperationalFiltered({ incident: 'denegadasDesistidas' })}
          onOpenGrupos={() => setIsGruposCoberturaModalOpen(true)}
          onOpenHistorico={() => {
            setIsHistoricoOpen(true);
            setShowWorkflow(false);
          }}
          onOpenIncidencias={() => openOperationalFiltered({ incident: 'conflictos' })}
          onOpenPendientes={() => openOperationalFiltered({ incident: 'porResolver' })}
          onOpenPeriodos={openPeriodoModal}
          onOpenPuestos={() => setIsPuestosModalOpen(true)}
          onOpenSolicitudes={() => openOperationalFiltered()}
          onOpenValidacion={() => openOperationalFiltered({ incident: 'porResolver' })}
          onPeriodoChange={(periodo) => setFilter('periodo', periodo)}
          pendientes={workflowStats.pendientes}
          periodo={mainPeriodo}
          periodos={periodos.length > 0 ? periodos : ['']}
          puestosCount={puestosTeletrabajo.length}
          total={workflowStats.total}
        />
      ) : (
        <>
          <div className="mb-1 flex items-center">
            <button
              className="inline-flex items-center gap-1.5 rounded-lg border border-metro-border bg-metro-surface px-2.5 py-1.5 text-xs font-semibold text-metro-secondary hover:border-metro-red hover:text-metro-text"
              onClick={() => setShowWorkflow(true)}
              type="button"
            >
              ← Inicio Teletrabajo
            </button>
          </div>
          <TeletrabajoPageHeader
            encuestaFileInputRef={fileInputRef}
            historicoFileInputRef={historicoFileInputRef}
            onEncuestaFileSelected={(file) => void handleImportEncuesta(file)}
            onHistoricoFileSelected={(file) => void handleImportHistorico(file)}
            onGenerateSampleEncuestaExcel={() => void handleGenerateSampleEncuestaExcel()}
            onGenerateSampleHistoricoExcel={() => void handleGenerateSampleHistoricoExcel()}
            onCreateSolicitud={openCreateEditor}
          />

          <TeletrabajoStatusMessages
        isEmployeesLoading={isEmployeesLoading}
        importSummary={importSummary}
        wordStatus={wordStatus}
      />

      <TeletrabajoFiltersBar filters={filters} periodos={periodos} onSetFilter={setFilter} />
      {(modalidadTab === 'ordinaria' || closureStatus) && <div className="rounded-xl border border-metro-border bg-metro-panel/50 p-3 space-y-2">
        {modalidadTab === 'ordinaria' && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-metro-muted">
            <span>Admisión ordinaria hasta {getTeletrabajoOrdinaryDeadline(mainPeriodo) ?? 'fecha no disponible'}.</span>
            {isTeletrabajoOrdinaryAdmissionClosed(mainPeriodo, new Date()) ? (
              ordinaryClosure ? (
                <span className="font-semibold text-emerald-300">
                  Fotografía registrada el {new Date(ordinaryClosure.capturedAt).toLocaleString('es-ES')}:
                  {' '}{ordinaryClosure.entries.length} expedientes ordinarios,
                  {' '}{ordinaryClosure.unclassifiedCount} sin clasificar en la captura.
                </span>
              ) : (
                <button
                  className="rounded-md border border-amber-400/50 px-2.5 py-1 text-amber-200 disabled:opacity-50"
                  disabled={closureLoading || !getTeletrabajoOrdinaryDeadline(mainPeriodo)}
                  onClick={() => void handleRegisterOrdinaryClosure()}
                  type="button"
                >
                  {closureLoading ? 'Registrando...' : 'Registrar fotografía de cierre'}
                </button>
              )
            ) : <span>Admisión abierta.</span>}
          </div>
        )}
        {ordinaryClosure && modalidadTab === 'ordinaria' && (
          <p className="text-[11px] text-metro-muted">
            La fotografía conserva los estados existentes en la fecha de captura; los expedientes siguen tramitándose.
            {ordinaryClosure.capturedAt.slice(0, 10) > ordinaryClosure.deadline
              ? ' Captura posterior al 31 de julio: no representa una reconstrucción certificada de aquella fecha.'
              : ''}
          </p>
        )}
        {closureStatus && <p role="status" className="text-xs text-amber-300">{closureStatus}</p>}
      </div>}

      <TeletrabajoIncidentSummaryBar
        activeFilter={incidentFilter}
        onChange={setIncidentFilter}
        stats={incidentStats}
      />

      {activeFilterChips.length > 0 && (
        <div className="mb-3">
          <ActiveFilterChips filters={activeFilterChips} onClearAll={clearActiveFilters} />
        </div>
      )}

      <TeletrabajoMainTableSection
        columns={teletrabajoTableColumns}
        employeesByEmpleado={employeesByEmpleado}
        filterLabel={teletrabajoFilterLabel ?? ''}
        gruposByIdMap={gruposByIdMap}
        mainPeriodo={`${mainPeriodo} · ${modalidadTab === 'ordinaria' ? 'Ordinarias' : modalidadTab === 'extraordinaria' ? 'Extraordinarias' : 'Sin clasificar'}`}
        onColumnOrderChange={setColumnOrder}
        onColumnWidthChange={setColumnWidth}
        onExportDireccion={() => void handleExportDireccion()}
        direccionExportScope={direccionExportScope}
        onDireccionExportScopeChange={setDireccionExportScope}
        onResetColumnWidths={resetColumnWidths}
        onResetPreferences={resetPreferences}
        onRowClick={openEditor}
        onSortChange={setSort}
        preferences={preferences}
        puestosByKey={puestosByKey}
        rows={sortedSolicitudes}
        solicitudesByPuestoCount={solicitudesByPuestoCount}
      />

      {(!filters.periodo || isHistoricoOpen) && (
        <TeletrabajoHistoricoSection
          columns={teletrabajoTableColumns}
          employeesByEmpleado={employeesByEmpleado}
          gruposByIdMap={gruposByIdMap}
          groups={historicoGroups}
          historicalCount={historicoSolicitudes.length}
          isOpen={isHistoricoOpen}
          onColumnOrderChange={setColumnOrder}
          onColumnWidthChange={setColumnWidth}
          onRowClick={openEditor}
          onSortChange={setSort}
          onToggle={() => setIsHistoricoOpen((current) => !current)}
          onTogglePeriodo={(periodo) =>
            setOpenHistoricoPeriodos((current) => ({
              ...current,
              [periodo]: !current[periodo],
            }))
          }
          openPeriodos={openHistoricoPeriodos}
          preferences={preferences}
          puestosByKey={puestosByKey}
          solicitudesByPuestoCount={solicitudesByPuestoCount}
        />
      )}

        </>
      )}

      {incidentTooltip && (
        <div
          className="pointer-events-none fixed z-[80] max-w-md rounded-xl border border-metro-border bg-slate-950 px-3 py-2 text-left text-xs font-semibold leading-relaxed text-metro-text shadow-card"
          style={{
            left: Math.max(12, Math.min(incidentTooltip.x + 12, window.innerWidth - 420)),
            top: incidentTooltip.y + 12,
          }}
        >
          {incidentTooltip.title}
        </div>
      )}

      {isPeriodoModalOpen && (
        <TeletrabajoPeriodoModal
          copyFromPreviousPeriodo={copyFromPreviousPeriodo}
          newPeriodoName={newPeriodoName}
          onClose={() => setIsPeriodoModalOpen(false)}
          onCreatePeriodo={() => void handleCreatePeriodo()}
          periodoStatus={periodoStatus}
          periodos={periodos}
          setCopyFromPreviousPeriodo={setCopyFromPreviousPeriodo}
          setNewPeriodoName={setNewPeriodoName}
          setSourcePeriodo={setSourcePeriodo}
          sourcePeriodo={sourcePeriodo}
        />
      )}

      {pendingEncuestaImport && (
        <TeletrabajoEncuestaImportModal
          masterPuestos={masterPuestos}
          onClose={() => setPendingEncuestaImport(null)}
          onConfirm={() => void handleResolvePendingEncuestaImport()}
          pendingEncuestaImport={pendingEncuestaImport}
          setPendingEncuestaImport={setPendingEncuestaImport}
        />
      )}

      {isPuestosModalOpen && (
        <TeletrabajoPuestosModal onClose={() => setIsPuestosModalOpen(false)} />
      )}
      {isGruposCoberturaModalOpen && (
        <TeletrabajoGruposCoberturaModal onClose={() => setIsGruposCoberturaModalOpen(false)} />
      )}

      {pendingHistoricoImport && (
        <TeletrabajoHistoricoImportModal
          onCancel={handleCancelImportHistorico}
          onConfirm={() => void handleConfirmImportHistorico()}
          pendingHistoricoImport={pendingHistoricoImport}
        />
      )}

      {editorMode && (
        <TeletrabajoEditor mode={editorMode} onDone={closeEditor} solicitud={editorSolicitud} />
      )}

      {dialogNode}
    </section>
  );
}
