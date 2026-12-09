import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import { CLOSED_TASK_PHASE, DEFAULT_TASK_PHASE, isTaskClosed, type Task } from '../../features/tareas/domain/task';
import { buildActaObservacionesFromSession } from '../../features/actas/domain/acta';
import { useActasStore } from '../../features/actas/store/useActasStore';
import { useTaskStore } from '../../features/tareas/store/useTaskStore';
import { buildImportedTaskRecord } from '../../features/tareas/store/taskCrud';
import { useConfiguracionStore } from '../../features/configuracion/store/useConfiguracionStore';
import { withSharedModuleLocks } from '../../services/sharedModuleLock';
import { useAppDialog } from '../../hooks/useAppDialog';
import { buildFilterLabel } from '../export/filterLabel';
import { ActionButton } from '../../components/ui/ActionButton';
import { CountBadge } from '../../components/ui/CountBadge';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchField } from '../../components/ui/SearchField';
import { Toolbar } from '../../components/ui/Toolbar';
import { InlineSaveFeedback } from '../../components/InlineSaveFeedback';
import { TaskEditor } from '../../components/TaskEditor';
import { type ModuleHelpSection } from '../../components/ModuleHelp';
import { ExportPrintButtons } from '../print/ExportPrintButtons';
import { buildImportedManagedSession, type ManagedSessionStateStore } from './createSessionStore';
import { loadSessionLinkedTasks, missingSessionTaskIds } from './sessionLinkedTaskLoader';
import { dueLinkedTaskIds, nextLinkedTaskRetry, nextLinkedTaskRetryAt, type LinkedTaskRetry } from './sessionLinkedTaskRetry';
import { measureSessionOperation } from './sessionPerformance';
import { parseSessionImportText, type SessionImportPreview } from './sessionImport';
import { HistoricSessionCard, SessionCard, SessionPanel } from './SessionManagementPageCards';
import { SessionImportPreviewModal } from './SessionImportPreviewModal';
import { SessionEditModal } from './SessionEditModal';
import { SessionCloseModal } from './SessionCloseModal';
import {
  matchesSessionSearch,
  groupClosedSessionsByYear,
  sessionExportColumns,
  sortOpenSessions,
} from './sessionManagementPage.helpers';
import {
  EMPTY_MANAGED_SESSION_DRAFT,
  isTaskInSessionPhase,
  managedSessionLabel,
  type ManagedSession,
  type ManagedSessionDraft,
  type ManagedSessionTaskResult,
  type SessionModuleConfig,
} from './session';

interface SessionManagementPageProps {
  config: SessionModuleConfig;
  useSessionStore: UseBoundStore<StoreApi<ManagedSessionStateStore>>;
  initialSessionId?: string | null;
  navigationNonce?: number;
  helpSections?: ModuleHelpSection[];
}

export function SessionManagementPage({
  config,
  initialSessionId = null,
  navigationNonce,
  useSessionStore,
  helpSections,
}: SessionManagementPageProps) {
  const {
    sessions,
    hasLoadedHistoricalSessions,
    load,
    loadHistoricalSessions,
    createWithConcurrencyCheck,
    removeWithConcurrencyCheck,
    updateWithConcurrencyCheck,
    addTaskWithConcurrencyCheck,
    removeTaskWithConcurrencyCheck,
    moveTaskWithConcurrencyCheck,
    reopenSessionWithConcurrencyCheck,
  } = useSessionStore();
  const {
    tasks,
    load: loadTasks,
    reloadFromStorage: reloadTasksFromStorage,
  } = useTaskStore();
  const [draft, setDraft] = useState<ManagedSessionDraft>(EMPTY_MANAGED_SESSION_DRAFT);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isRefreshingTasks, setIsRefreshingTasks] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<ManagedSessionDraft>(EMPTY_MANAGED_SESSION_DRAFT);
  const [openPanel, setOpenPanel] = useState<'open' | 'history'>('open');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [openHistoryYears, setOpenHistoryYears] = useState<Record<string, boolean>>({});
  const [closingSessionId, setClosingSessionId] = useState<string | null>(null);
  const [pointResults, setPointResults] = useState<Record<string, ManagedSessionTaskResult>>({});
  const [importPreview, setImportPreview] = useState<SessionImportPreview | null>(null);
  const [importError, setImportError] = useState('');
  const [sessionSearch, setSessionSearch] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const processedNavigationNonceRef = useRef<number | undefined>(undefined);
  const { alert, confirm, dialogNode } = useAppDialog();

  useEffect(() => {
    load();
    loadTasks();
  }, [load, loadTasks]);

  useEffect(() => {
    if ((sessionSearch.trim().length >= 2 || openPanel === 'history') &&
        !hasLoadedHistoricalSessions) {
      loadHistoricalSessions();
    }
  }, [hasLoadedHistoricalSessions, loadHistoricalSessions, openPanel, sessionSearch]);

  // Los puntos históricos se recuperan por ID y solo en las sesiones que
  // se están consultando; no contaminan el store global ni obligan a
  // cargar todas las tareas cerradas de la empresa.
  const [linkedTasks, setLinkedTasks] = useState<Map<string, Task>>(new Map());
  const [retryTick, setRetryTick] = useState(0);
  const inFlightLinkedTaskIds = useRef<Set<string>>(new Set());
  const linkedTaskRetries = useRef<Map<string, LinkedTaskRetry>>(new Map());
  const tasksById = useMemo(() => {
    const map = new Map(linkedTasks);
    tasks.forEach((task) => map.set(task.id, task));
    return map;
  }, [linkedTasks, tasks]);

  const missingReferencedIds = useMemo(() => {
    const showHistory = sessionSearch.trim().length >= 2 || openPanel === 'history';
    const relevantSessions = showHistory
      ? sessions
      : sessions.filter((session) => session.status === 'open');
    return missingSessionTaskIds(relevantSessions, new Set(tasksById.keys()));
  }, [openPanel, sessionSearch, sessions, tasksById]);

  useEffect(() => {
    // La cuenta atrás solo afecta a referencias aún ausentes. No hacemos
    // polling del histórico completo ni reintentamos con cada render.
    const nextAt = nextLinkedTaskRetryAt(
      missingReferencedIds, inFlightLinkedTaskIds.current, linkedTaskRetries.current, Date.now(),
    );
    if (nextAt === null) return;
    const timer = window.setTimeout(() => setRetryTick((current) => current + 1),
      Math.max(1, nextAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [missingReferencedIds, retryTick]);

  useEffect(() => {
    if (!window.traccion?.loadTaskRecords) return;
    const due = dueLinkedTaskIds(
      missingReferencedIds, inFlightLinkedTaskIds.current, linkedTaskRetries.current, Date.now(),
    );
    if (due.length === 0) return;
    due.forEach((id) => inFlightLinkedTaskIds.current.add(id));
    void measureSessionOperation(config.moduleId, 'puntos vinculados', () => loadSessionLinkedTasks(due))
      .then((loaded) => {
        const loadedIds = new Set(loaded.map((task) => task.id));
        for (const id of due) {
          if (loadedIds.has(id)) linkedTaskRetries.current.delete(id);
          else linkedTaskRetries.current.set(id, nextLinkedTaskRetry(linkedTaskRetries.current.get(id), Date.now()));
        }
        if (loaded.length > 0) {
          setLinkedTasks((previous) => {
            const next = new Map(previous);
            loaded.forEach((task) => next.set(task.id, task));
            return next;
          });
        }
      })
      .catch((error: unknown) => {
        for (const id of due) {
          linkedTaskRetries.current.set(id, nextLinkedTaskRetry(linkedTaskRetries.current.get(id), Date.now()));
        }
        console.warn('[sesiones] No se han podido recuperar los puntos vinculados.', error);
      })
      .finally(() => {
        due.forEach((id) => inFlightLinkedTaskIds.current.delete(id));
        setRetryTick((current) => current + 1);
      });
  }, [config.moduleId, missingReferencedIds, retryTick]);
  const rutaResumenComites = useConfiguracionStore((state) => state.rutaResumenComites);
  const rutaResumenParitaria = useConfiguracionStore((state) => state.rutaResumenParitaria);

  const updateSummaryForSession = async (session: ManagedSession) => {
    if (config.moduleId !== 'comite' && config.moduleId !== 'paritaria') return { ok: true, message: '' };
    const updater = config.moduleId === 'comite'
      ? window.traccion?.updateCommitteeSummaryWord
      : window.traccion?.updateParitariaSummaryWord;
    const folderPath = config.moduleId === 'comite' ? rutaResumenComites : rutaResumenParitaria;
    const label = config.moduleId === 'comite' ? 'Comité' : 'Paritaria';
    if (!updater) return { ok: false, message: 'La actualización del resumen Word no está disponible. Reinicia TrAcción.' };
    if (!folderPath.trim()) return { ok: false, message: `No hay carpeta configurada para el resumen histórico de ${label}. Configúrala en Ajustes.` };
    const missingTaskIds = session.items.filter((taskId) => !tasksById.get(taskId)?.titulo?.trim());
    if (missingTaskIds.length) {
      return { ok: false, message: `No se han podido recuperar ${missingTaskIds.length} puntos del orden del día. Recarga Tareas antes de reintentar.` };
    }
    const points = session.items.map((taskId) => tasksById.get(taskId)!.titulo.trim());
    return measureSessionOperation(config.moduleId, 'resumen Word', () =>
      updater({ folderPath, code: session.code, date: session.date, points }),
      (result) => !result.ok,
    );
  };
  const openSessions = useMemo(
    () => sortOpenSessions(sessions.filter((session) => session.status === 'open')),
    [sessions],
  );
  const closedSessions = useMemo(
    () => sessions.filter((session) => session.status === 'closed'),
    [sessions],
  );
  const hasSessionSearch = sessionSearch.trim().length >= 2;
  const effectiveSessionSearch = hasSessionSearch ? sessionSearch : '';
  const filteredOpenSessions = useMemo(
    () =>
      openSessions.filter((session) =>
        matchesSessionSearch(session, tasksById, config, effectiveSessionSearch),
      ),
    [config, effectiveSessionSearch, openSessions, tasksById],
  );
  const shouldRenderClosedSessions = hasSessionSearch || openPanel === 'history';
  const filteredClosedSessions = useMemo(
    () =>
      shouldRenderClosedSessions
        ? closedSessions.filter((session) =>
            matchesSessionSearch(session, tasksById, config, effectiveSessionSearch),
          )
        : [],
    [closedSessions, config, effectiveSessionSearch, shouldRenderClosedSessions, tasksById],
  );
  const closedSessionCount = shouldRenderClosedSessions
    ? filteredClosedSessions.length
    : hasLoadedHistoricalSessions
      ? closedSessions.length
      : 0;
  const closedSessionGroups = useMemo(
    () => (shouldRenderClosedSessions ? groupClosedSessionsByYear(filteredClosedSessions) : []),
    [filteredClosedSessions, shouldRenderClosedSessions],
  );
  const availableTasks = useMemo(
    () =>
      tasks
        .filter((task) => isTaskInSessionPhase(task, config.taskPhase))
        .sort((first, second) => first.titulo.localeCompare(second.titulo, 'es')),
    [config.taskPhase, tasks],
  );
  const closingSession = closingSessionId
    ? (sessions.find((session) => session.id === closingSessionId) ?? null)
    : null;
  const editingSession = editingSessionId
    ? (sessions.find((session) => session.id === editingSessionId) ?? null)
    : null;
  const editingTask = editingTaskId
    ? (tasks.find((task) => task.id === editingTaskId) ?? null)
    : null;
  const canEditSessions = config.moduleId === 'comite' || config.moduleId === 'paritaria';
  const showSearchInHeader = config.moduleId === 'comite' || config.moduleId === 'paritaria';
  const sessionFilterLabel = buildFilterLabel([
    ['Módulo', config.title],
    ['Búsqueda', sessionSearch],
  ]);
  const moduleImportKind = config.moduleId === 'paritaria' ? 'paritaria' : 'comite';
  const relevantImportSessions = useMemo(
    () => importPreview?.sessions.filter((session) => session.kind === moduleImportKind) ?? [],
    [importPreview, moduleImportKind],
  );
  const relevantTaskExternalKeys = useMemo(
    () => new Set(relevantImportSessions.flatMap((session) => session.taskExternalKeys)),
    [relevantImportSessions],
  );
  const relevantImportTasks = useMemo(
    () =>
      importPreview?.tasks.filter((task) => relevantTaskExternalKeys.has(task.externalKey)) ?? [],
    [importPreview, relevantTaskExternalKeys],
  );

  useEffect(() => {
    if (!initialSessionId || navigationNonce === undefined) {
      return;
    }

    if (processedNavigationNonceRef.current === navigationNonce) {
      return;
    }

    const targetSession = sessions.find((session) => session.id === initialSessionId);
    if (!targetSession) {
      if (!hasLoadedHistoricalSessions) {
        loadHistoricalSessions();
      }
      return;
    }

    setSessionSearch('');
    setOpenPanel(targetSession.status === 'closed' ? 'history' : 'open');
    setExpandedSessionId(targetSession.id);
    if (targetSession.status === 'closed') {
      const year = groupClosedSessionsByYear([targetSession])[0]?.year;
      if (year) setOpenHistoryYears((current) => ({ ...current, [year]: true }));
    }
    processedNavigationNonceRef.current = navigationNonce;
  }, [hasLoadedHistoricalSessions, initialSessionId, loadHistoricalSessions, navigationNonce, sessions]);

  const updateDraft = <K extends keyof ManagedSessionDraft>(
    key: K,
    value: ManagedSessionDraft[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const updateEditDraft = <K extends keyof ManagedSessionDraft>(
    key: K,
    value: ManagedSessionDraft[K],
  ) => {
    setEditDraft((current) => ({ ...current, [key]: value }));
  };

  const handleCreate = async () => {
    if (!draft.date || !draft.code.trim()) {
      await alert('Indica al menos fecha y código documental de la sesión.', { type: 'warning' });
      return;
    }

    try {
      await withSharedModuleLocks([{ module: config.moduleId, label: config.title }], async () => {
        const result = await createWithConcurrencyCheck(draft);
        if (!result.ok || !result.sessionId) {
          throw new Error(result.message);
        }

        setDraft(EMPTY_MANAGED_SESSION_DRAFT);
        setIsCreateOpen(false);
        setOpenPanel('open');
        setExpandedSessionId(result.sessionId);
      });
    } catch (error) {
      await alert(error instanceof Error ? error.message : 'No se ha podido crear la sesión.', {
        type: 'error',
      });
    }
  };

  const openCloseModal = (session: ManagedSession) => {
    setPointResults({});
    setClosingSessionId(session.id);
  };

  const openEditModal = (session: ManagedSession) => {
    if (!canEditSessions) {
      return;
    }

    setEditDraft({
      date: session.date,
      code: session.code,
      title: session.title,
      notes: session.notes,
      observations: session.observations ?? '',
    });
    setEditingSessionId(session.id);
  };

  const cancelEditSession = () => {
    setEditingSessionId(null);
    setEditDraft(EMPTY_MANAGED_SESSION_DRAFT);
  };

  const saveEditSession = async () => {
    if (!editingSession) {
      return;
    }

    if (!editDraft.date || !editDraft.code.trim()) {
      await alert('Indica al menos fecha y código documental de la sesión.', { type: 'warning' });
      return;
    }

    try {
      await withSharedModuleLocks([{ module: config.moduleId, label: config.title }], async () => {
        const result = await updateWithConcurrencyCheck(
          editingSession.id,
          editDraft,
          editingSession.updatedAt ?? null,
        );
        if (!result.ok) {
          throw new Error(result.message);
        }

        cancelEditSession();
      });
    } catch (error) {
      await alert(error instanceof Error ? error.message : 'No se ha podido guardar la sesión.', {
        type: 'error',
      });
    }
  };

  const handleRemoveSession = async (session: ManagedSession) => {
    try {
      await withSharedModuleLocks([{ module: config.moduleId, label: config.title }], async () => {
        const result = await removeWithConcurrencyCheck(session.id, session.updatedAt ?? null);
        if (!result.ok) {
          throw new Error(result.message);
        }

        if (expandedSessionId === session.id) {
          setExpandedSessionId(null);
        }
      });
    } catch (error) {
      await alert(error instanceof Error ? error.message : 'No se ha podido eliminar la sesión.', {
        type: 'error',
      });
    }
  };

  const openEditTaskModal = async (
    session: ManagedSession,
    taskId: string,
    isReadOnly: boolean,
  ) => {
    if (session.status !== 'open' || isReadOnly) {
      return;
    }

    const task = tasksById.get(taskId);
    if (!task) {
      await alert(
        'No se ha encontrado el punto seleccionado. Recarga la sesión antes de continuar.',
        {
          type: 'warning',
        },
      );
      return;
    }

    setEditingTaskId(task.id);
  };

  const refreshSessionTasks = async () => {
    if (isRefreshingTasks) return;
    setIsRefreshingTasks(true);
    try {
      await reloadTasksFromStorage();
    } catch (error) {
      await alert(error instanceof Error ? error.message : 'No se pudieron actualizar las tareas.', { type: 'error' });
    } finally {
      setIsRefreshingTasks(false);
    }
  };

  const handleAddTaskToSession = async (session: ManagedSession, taskId: string) => {
    try {
      await withSharedModuleLocks([{ module: config.moduleId, label: config.title }], async () => {
        const result = await addTaskWithConcurrencyCheck(
          session.id,
          taskId,
          session.updatedAt ?? null,
        );
        if (!result.ok) {
          throw new Error(result.message);
        }
      });
    } catch (error) {
      await alert(error instanceof Error ? error.message : 'No se ha podido añadir el punto.', {
        type: 'error',
      });
    }
  };

  const handleRemoveTaskFromSession = async (session: ManagedSession, taskId: string) => {
    try {
      await withSharedModuleLocks([{ module: config.moduleId, label: config.title }], async () => {
        const result = await removeTaskWithConcurrencyCheck(
          session.id,
          taskId,
          session.updatedAt ?? null,
        );
        if (!result.ok) {
          throw new Error(result.message);
        }
      });
    } catch (error) {
      await alert(error instanceof Error ? error.message : 'No se ha podido quitar el punto.', {
        type: 'error',
      });
    }
  };

  const handleMoveTaskInSession = async (
    session: ManagedSession,
    taskId: string,
    direction: 'up' | 'down',
  ) => {
    try {
      await withSharedModuleLocks([{ module: config.moduleId, label: config.title }], async () => {
        const result = await moveTaskWithConcurrencyCheck(
          session.id,
          taskId,
          direction,
          session.updatedAt ?? null,
        );
        if (!result.ok) {
          throw new Error(result.message);
        }
      });
    } catch (error) {
      await alert(error instanceof Error ? error.message : 'No se ha podido reordenar el punto.', {
        type: 'error',
      });
    }
  };

  const handleReopenSession = async (session: ManagedSession) => {
    const confirmed = await confirm(
      '¿Reabrir esta sesión?\n\nLa sesión volverá a sesiones abiertas. Las tareas que se cerraron al resolver puntos no se reabrirán automáticamente, ya que no es posible reconstruir con seguridad su estado anterior.',
      { confirmLabel: 'Reabrir sesión', cancelLabel: 'Cancelar', title: 'Reabrir sesión' },
    );
    if (!confirmed) {
      return;
    }

    try {
      await withSharedModuleLocks([{ module: config.moduleId, label: config.title }], async () => {
        const result = await reopenSessionWithConcurrencyCheck(
          session.id,
          session.updatedAt ?? null,
        );
        if (!result.ok) {
          throw new Error(result.message);
        }
      });
      setOpenPanel('open');
      setExpandedSessionId(session.id);
    } catch (error) {
      await alert(
        error instanceof Error ? error.message : 'No se ha podido reabrir la sesión.',
        { type: 'error' },
      );
    }
  };

  const confirmCloseSession = async () => {
    if (!closingSession) {
      return;
    }

    try {
      const unclassifiedIds = closingSession.items.filter((taskId) => !pointResults[taskId]);
      if (unclassifiedIds.length > 0) {
        await alert('Clasifica el resultado de todos los puntos antes de cerrar la sesión.', { type: 'warning' });
        return;
      }

      const resolvedIds = closingSession.items.filter((taskId) => pointResults[taskId] === 'resolved');
      const handledIds = closingSession.items.filter((taskId) => ['resolved', 'followup'].includes(pointResults[taskId]));
      const treatedTasks = handledIds.flatMap((taskId) => {
        const task = tasksById.get(taskId);
        return task ? [task] : [];
      });
      const shouldCreateActa = await confirm('¿Desea crear un registro en Actas?', {
        confirmLabel: 'Crear acta',
        cancelLabel: 'No crear',
        title: 'Crear acta',
      });

      let summarySession: ManagedSession | null = null;

      await withSharedModuleLocks(
        [
          { module: config.moduleId, label: config.title },
          { module: 'tareas', label: 'Tareas' },
          { module: 'actas', label: 'Actas' },
        ],
        async (guard) => {
          const atomicClose = window.traccion?.closeSessionWorkflowAtomically;
          if (!atomicClose) {
            throw new Error(
              'El cierre transaccional no está disponible en esta versión. Reinicia TrAcción antes de continuar.',
            );
          }

          const now = new Date().toISOString();
          const handledSet = new Set(handledIds);
          const closedSession: ManagedSession = {
            ...closingSession,
            status: 'closed',
            treatedTaskIds: closingSession.items.filter((taskId) => handledSet.has(taskId)),
            untreatedTaskIds: closingSession.items.filter((taskId) => !handledSet.has(taskId)),
            taskResults: Object.fromEntries(
              closingSession.items.map((taskId) => [taskId, pointResults[taskId] as ManagedSessionTaskResult]),
            ),
            updatedAt: now,
            closedAt: now,
          };

          const resolvedSet = new Set(resolvedIds);
          const updatedTasks = treatedTasks
            .filter((task) => !task.deletedAt && !isTaskClosed(task))
            .map((task) => {
              const isResolved = resolvedSet.has(task.id);
              const trackingText = isResolved
                ? `Tratada y resuelta en ${config.closeTrackingLabel} (${managedSessionLabel(closedSession)}).`
                : `Tratada en ${config.closeTrackingLabel} (${managedSessionLabel(closedSession)}). Requiere seguimiento.`;

              return {
                ...task,
                estado: isResolved ? ('cerrada' as const) : task.estado,
                fase: isResolved
                  ? CLOSED_TASK_PHASE
                  : task.fase.trim().toLowerCase() === config.taskPhase ? DEFAULT_TASK_PHASE : task.fase,
                seguimiento: [
                  { fechaHora: now, texto: trackingText },
                  ...task.seguimiento,
                ],
                closedAt: isResolved ? (task.closedAt ?? now) : task.closedAt,
                updatedAt: now,
              };
            });

          const acta = shouldCreateActa
            ? {
                id: `acta-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
                titulo: closedSession.title.trim(),
                tipo: config.moduleId === 'comite' ? 'Comité' : 'Paritaria',
                fechaSesion: closedSession.date,
                fechaCreacion: now.slice(0, 10),
                estado: 'Pendiente de realizar' as const,
                fechaLimite: '',
                observaciones: buildActaObservacionesFromSession(closedSession, treatedTasks).trim(),
                alegaciones: [],
                actualizaciones: [],
                actaPath: '',
                closedAt: null,
                createdAt: now,
                updatedAt: now,
                sourceSessionId: closedSession.id,
              }
            : null;

          guard.assertActive();
          const result = await measureSessionOperation(config.moduleId, 'cierre SQLite', () => atomicClose({
            module: config.moduleId === 'comite' ? 'comite' : 'paritaria',
            session: {
              id: closedSession.id,
              value: JSON.stringify(closedSession),
              expectedUpdatedAt: closingSession.updatedAt ?? null,
            },
            tasks: updatedTasks.map((task) => ({
              id: task.id,
              value: JSON.stringify(task),
              expectedUpdatedAt: tasksById.get(task.id)?.updatedAt ?? null,
            })),
            acta: acta
              ? {
                  id: acta.id,
                  value: JSON.stringify(acta),
                  sourceSessionId: closedSession.id,
                }
              : null,
          }), (response) => !response.ok);

          if (!result.ok) {
            throw new Error(result.message);
          }

          if (config.moduleId === 'comite' || config.moduleId === 'paritaria') summarySession = closedSession;

          await load();
          await loadTasks();
          useActasStore.getState().load();

          setClosingSessionId(null);
          setPointResults({});
          setExpandedSessionId(null);
          setOpenPanel('history');
        },
      );

      if (summarySession) {
        const summaryResult = await updateSummaryForSession(summarySession);
        if (!summaryResult.ok) {
          const label = config.moduleId === 'comite' ? 'Comité' : 'Paritaria';
          const article = config.moduleId === 'comite' ? 'El' : 'La';
          await alert(
            `${article} ${label} se ha cerrado correctamente, pero no se ha podido actualizar el resumen histórico Word.\n\n${summaryResult.message}\n\nPuedes reintentarlo desde el histórico de ${label}.`,
            { type: 'warning' },
          );
        }
      }
    } catch (error) {
      await alert(
        error instanceof Error
          ? error.message
          : 'No se ha podido cerrar la sesión de forma segura. No se ha aplicado ningún cambio.',
        { type: 'error' },
      );
    }
  };

  const handleUpdateSummary = async (session: ManagedSession) => {
    const result = await updateSummaryForSession(session);
    await alert(result.message || (result.ok ? 'Resumen histórico actualizado.' : 'No se ha podido actualizar el resumen histórico.'), {
      type: result.ok ? 'info' : 'error',
    });
  };

  const openImporter = () => {
    setImportError('');
    fileInputRef.current?.click();
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }

    setImportError('');
    try {
      const extension = file.name.split('.').pop()?.toLowerCase();
      let text = '';

      if (extension === 'docx') {
        const extractor = window.traccion?.extractDocxText;
        if (!extractor) {
          throw new Error('El lector de Word no está disponible en esta ejecución.');
        }
        const result = await extractor(await file.arrayBuffer());
        if (!result.ok || !result.text) {
          throw new Error(result.message || 'No se ha podido leer el documento Word.');
        }
        text = result.text;
      } else {
        text = await file.text();
      }

      const preview = parseSessionImportText(text, moduleImportKind);
      setImportPreview(preview);
      const matchingSessions = preview.sessions.filter(
        (session) => session.kind === moduleImportKind,
      );
      if (matchingSessions.length === 0) {
        setImportError(
          `El documento se ha leído, pero no se han detectado sesiones para ${config.title}.`,
        );
      }
    } catch (error) {
      setImportPreview(null);
      setImportError(
        error instanceof Error ? error.message : 'No se ha podido importar el documento.',
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const confirmImport = async () => {
    if (!importPreview || relevantImportSessions.length === 0) {
      return;
    }

    setImportError('');
    try {
      await withSharedModuleLocks(
        [
          { module: config.moduleId, label: config.title },
          { module: 'tareas', label: 'Tareas' },
        ],
        async (guard) => {
          const latestSessions = useSessionStore.getState().sessions;
          const importableSessions = relevantImportSessions.filter((session) => {
            const normalizedCode = session.draft.code.trim().toLowerCase();
            return !latestSessions.some(
              (existingSession) =>
                existingSession.code.trim().toLowerCase() === normalizedCode &&
                existingSession.date === session.draft.date,
            );
          });
          const importableTaskKeys = new Set(
            importableSessions.flatMap((session) => session.taskExternalKeys),
          );
          const closedAtByTaskExternalKey = new Map(
            importableSessions.flatMap((session) =>
              session.taskExternalKeys.map(
                (externalKey) =>
                  [
                    externalKey,
                    session.draft.date ? `${session.draft.date}T00:00:00.000Z` : null,
                  ] as const,
              ),
            ),
          );
          const importableTasks = relevantImportTasks
            .filter((task) => importableTaskKeys.has(task.externalKey))
            .map((task) => ({
              ...task,
              closedAt: closedAtByTaskExternalKey.get(task.externalKey) ?? null,
            }));
          const atomicImport = window.traccion?.importSessionHistoryAtomically;
          if (!atomicImport) {
            throw new Error('La importación histórica transaccional no está disponible. Reinicia TrAcción antes de continuar.');
          }
          const now = new Date().toISOString();
          const taskPayload = importableTasks.map((task) => {
            const record = buildImportedTaskRecord(task, now);
            return { externalKey: task.externalKey, id: record.id, value: JSON.stringify(record) };
          });
          const sessionPayload = importableSessions.map((session) => {
            const record = buildImportedManagedSession(
              config,
              { externalKey: session.externalKey, draft: session.draft, taskIds: [] },
              now,
            );
            return {
              externalKey: session.externalKey,
              id: record.id,
              value: JSON.stringify(record),
              taskExternalKeys: session.taskExternalKeys,
            };
          });
          guard.assertActive();
          const importedSessionsResult = await atomicImport({
            module: moduleImportKind,
            tasks: taskPayload,
            sessions: sessionPayload,
          });
          if (!importedSessionsResult.ok) throw new Error(importedSessionsResult.message);

          await reloadTasksFromStorage();
          loadHistoricalSessions();
          setOpenPanel('history');
          setImportPreview(null);
          await alert(
            importedSessionsResult.importedSessionCount > 0
              ? `Importación completada: ${importedSessionsResult.importedSessionCount} sesiones históricas y ${importedSessionsResult.createdTaskCount} puntos históricos nuevos.`
              : 'No se han creado sesiones nuevas. El histórico ya estaba importado.',
            { type: 'info' },
          );
        },
      );
    } catch (error) {
      setImportError(
        error instanceof Error
          ? error.message
          : 'No se ha podido confirmar la importación de forma segura.',
      );
    }
  };

  return (
    <section
      className="space-y-3"
      id={config.moduleId}
    >
      <PageHeader
        actions={
          <Toolbar
            filters={
              showSearchInHeader ? (
                <>
                  <SearchField
                    aria-label={`Buscar en ${config.shortTitle}`}
                    onChange={(event) => setSessionSearch(event.target.value)}
                    onClear={() => setSessionSearch('')}
                    placeholder="Buscar sesiones o puntos..."
                    value={sessionSearch}
                    wrapperClassName="min-w-[240px]"
                  />
                  <CountBadge>
                    {filteredOpenSessions.length + closedSessionCount}/{sessions.length}
                  </CountBadge>
                </>
              ) : undefined
            }
            actions={
              <>
                <ExportPrintButtons
                  payload={{
                    title: config.exportTitle,
                    filename: config.exportFilename,
                    columns: sessionExportColumns,
                    rows: sessions,
                    filterLabel: sessionFilterLabel,
                  }}
                  size="sm"
                />
                <input
                  accept=".docx,.txt"
                  className="hidden"
                  onChange={(event) => handleImportFile(event.target.files?.[0])}
                  ref={fileInputRef}
                  type="file"
                />
                <ActionButton iconOnly={false} onClick={openImporter} variant="word" size="sm">
                  Importar Word
                </ActionButton>
                <ActionButton
                  iconOnly={false}
                  onClick={() => setIsCreateOpen((current) => !current)}
                  variant="add"
                  size="sm"
                >
                  {config.createButtonLabel}
                </ActionButton>
              </>
            }
          />
        }
        helpSections={helpSections}
        helpSubtitle={`Guía rápida de sesiones, puntos, cierre e histórico de ${config.title}.`}
        helpTitle={config.title}
        status={<InlineSaveFeedback />}
        title={config.title}
      />

      {isCreateOpen && (
        <div className="ui-section mb-3 p-3">
          <div className="grid grid-cols-[150px_180px_minmax(220px,1fr)] gap-2 overflow-x-auto">
            <input
              className="ui-control"
              onChange={(event) => updateDraft('date', event.target.value)}
              type="date"
              value={draft.date}
            />
            <input
              className="ui-control"
              onChange={(event) => updateDraft('code', event.target.value)}
              placeholder="Código documento"
              value={draft.code}
            />
            <input
              className="ui-control"
              onChange={(event) => updateDraft('title', event.target.value)}
              placeholder="Título / referencia de la sesión"
              value={draft.title}
            />
          </div>
          <textarea
            className="ui-control mt-2 min-h-[72px] w-full resize-y"
            onChange={(event) => updateDraft('observations', event.target.value)}
            placeholder="Observaciones / pequeño resumen de la sesión"
            value={draft.observations}
          />
          <textarea
            className="ui-control mt-2 min-h-[56px] w-full resize-y"
            onChange={(event) => updateDraft('notes', event.target.value)}
            placeholder="Notas internas o documentación asociada (opcional)"
            value={draft.notes}
          />
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <button
              className="ui-button ui-button--secondary"
              onClick={() => setIsCreateOpen(false)}
              type="button"
            >
              Cancelar
            </button>
            <button
              className="ui-button ui-button--primary"
              onClick={handleCreate}
              type="button"
            >
              Crear sesión
            </button>
          </div>
        </div>
      )}

      {!showSearchInHeader && (
        <div className="ui-section mb-3 p-3">
          <label
            className="flex items-center gap-2 text-xs font-bold text-metro-muted"
            htmlFor={`${config.moduleId}-session-search`}
          >
            <Search size={14} className="text-metro-red" /> Buscar en {config.shortTitle}
          </label>
          <div className="mt-2 flex flex-row flex-wrap items-center gap-2">
            <input
              className="ui-control min-w-0 flex-1"
              id={`${config.moduleId}-session-search`}
              onChange={(event) => setSessionSearch(event.target.value)}
              placeholder="Buscar por sesión, fecha, código, punto, sindicato, responsable, descripción..."
              type="search"
              value={sessionSearch}
            />
            <span className="rounded-lg border border-metro-border bg-metro-surface px-3 py-2 text-xs text-metro-muted">
              {filteredOpenSessions.length + closedSessionCount} de {sessions.length} sesiones
            </span>
            {sessionSearch && (
              <button
                className="ui-button ui-button--secondary ui-button--compact"
                onClick={() => setSessionSearch('')}
                type="button"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4">
        <SessionPanel
          count={filteredOpenSessions.length}
          isOpen={hasSessionSearch || openPanel === 'open'}
          label="Sesiones abiertas"
          onToggle={() => setOpenPanel(openPanel === 'open' ? 'history' : 'open')}
        >
          {filteredOpenSessions.length === 0 && (
            <p className="text-sm text-metro-muted">
              {hasSessionSearch
                ? 'No hay sesiones abiertas que coincidan con la búsqueda.'
                : 'No hay sesiones abiertas.'}
            </p>
          )}
          {filteredOpenSessions.map((session) => (
            <SessionCard
              addTask={handleAddTaskToSession}
              availableTasks={availableTasks}
              isRefreshingTasks={isRefreshingTasks}
              onRefreshTasks={() => void refreshSessionTasks()}
              config={config}
              isExpanded={expandedSessionId === session.id}
              key={session.id}
              moveTask={handleMoveTaskInSession}
              onEditTask={openEditTaskModal}
              onClose={openCloseModal}
              onEdit={canEditSessions ? openEditModal : undefined}
              onRemove={handleRemoveSession}
              onToggle={() => {
                if (expandedSessionId !== session.id) void refreshSessionTasks();
                setExpandedSessionId((current) => (current === session.id ? null : session.id));
              }}
              removeTask={handleRemoveTaskFromSession}
              session={session}
              tasksById={tasksById}
            />
          ))}
        </SessionPanel>

        <SessionPanel
          count={closedSessionCount}
          isOpen={hasSessionSearch || openPanel === 'history'}
          label="Histórico de sesiones"
          onToggle={() => setOpenPanel(openPanel === 'history' ? 'open' : 'history')}
        >
          {!hasLoadedHistoricalSessions && !hasSessionSearch && (
            <p className="text-sm text-metro-muted">
              El histórico se cargará al abrir este panel o buscar sesiones cerradas.
            </p>
          )}
          {closedSessionCount === 0 && hasLoadedHistoricalSessions && (
            <p className="text-sm text-metro-muted">
              {hasSessionSearch
                ? 'No hay sesiones cerradas que coincidan con la búsqueda.'
                : 'No hay sesiones cerradas.'}
            </p>
          )}
          {closedSessionGroups.map((group) => {
            const isYearOpen = hasSessionSearch || (openHistoryYears[group.year] ?? false);

            return (
              <div
                className="overflow-hidden rounded-xl border border-metro-border"
                key={group.year}
              >
                <button
                  className="flex w-full items-center justify-between bg-metro-panel px-3 py-2 text-left text-sm font-bold text-metro-text hover:bg-metro-red/10"
                  onClick={() =>
                    setOpenHistoryYears((current) => ({ ...current, [group.year]: !isYearOpen }))
                  }
                  type="button"
                >
                  <span className="flex items-center gap-2">
                    {isYearOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    {group.year}
                  </span>
                  <CountBadge>{group.sessions.length}</CountBadge>
                </button>
                {isYearOpen && (
                  <div className="space-y-3 border-t border-metro-border bg-metro-surface p-3">
                    {group.sessions.map((session) => (
                      <HistoricSessionCard
                        config={config}
                        key={session.id}
                        highlighted={expandedSessionId === session.id}
                        onEdit={canEditSessions ? openEditModal : undefined}
                        onConfirm={confirm}
                        onRemove={handleRemoveSession}
                        onReopen={handleReopenSession}
                        onUpdateSummary={(config.moduleId === 'comite' || config.moduleId === 'paritaria') ? handleUpdateSummary : undefined}
                        session={session}
                        tasksById={tasksById}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </SessionPanel>
      </div>

      {importError && (
        <div className="mt-3 rounded-xl border border-red-500/40 bg-red-950/20 px-3 py-2 text-sm font-semibold text-red-100">
          {importError}
        </div>
      )}

      {importPreview && (
        <SessionImportPreviewModal
          config={config}
          ignoredLineCount={importPreview.ignoredLines.length}
          onCancel={() => setImportPreview(null)}
          onConfirm={() => void confirmImport()}
          relevantImportSessions={relevantImportSessions}
          relevantImportTaskCount={relevantImportTasks.length}
        />
      )}

      {editingSession && (
        <SessionEditModal
          config={config}
          editDraft={editDraft}
          onCancel={cancelEditSession}
          onSave={() => void saveEditSession()}
          updateEditDraft={updateEditDraft}
        />
      )}

      {editingTaskId && (
        <TaskEditor mode="edit" onDone={() => setEditingTaskId(null)} task={editingTask} />
      )}

      {closingSession && (
        <SessionCloseModal
          closingSession={closingSession}
          config={config}
          onCancel={() => setClosingSessionId(null)}
          onConfirm={() => void confirmCloseSession()}
          pointResults={pointResults}
          setPointResults={setPointResults}
          tasksById={tasksById}
        />
      )}
      {dialogNode}
    </section>
  );
}
