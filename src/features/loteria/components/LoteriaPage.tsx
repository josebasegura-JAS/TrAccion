import { isAutomaticExcelEnabled } from '../../../shared/export/excelGenerationPolicy';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CircleDollarSign,
  ClipboardCheck,
  Copy,
  Download,
  Euro,
  Mail,
  Plus,
  Save,
  Search,
  Ticket,
  UserRound,
  UserRoundPlus,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { InlineNotice } from '../../../components/ui/InlineNotice';
import { ActionButton } from '../../../components/ui/ActionButton';
import { FloatingSaveAction } from '../../../components/ui/FloatingSaveAction';
import type { Employee } from '../../plantilla/domain/employee';
import { useEmployeeStore } from '../../plantilla/store/useEmployeeStore';
import {
  lotteryAvailableCount,
  lotteryAvailableCountByNumber,
  lotteryBizumTotal,
  lotteryTransferTotal,
  lotteryCashOnHand,
  lotteryOrderedCount,
  lotteryPaidTotal,
  lotteryPendingPaymentAmount,
  lotteryRequestedCount,
  lotteryRequestedCountByNumber,
  type LotteryCampaign,
  type LotteryRequest,
} from '../domain/loteria';
import { useLoteriaStore } from '../store/useLoteriaStore';
import { useConfiguracionStore } from '../../configuracion/store/useConfiguracionStore';
import { useUnsavedChanges } from '../../../hooks/useUnsavedChanges';
import { useAppDialog } from '../../../hooks/useAppDialog';
import { hasLotteryRemoteConflict, reconcileLotteryDraft } from '../domain/loteriaDraftSync';
import { exportSavedLotteryCampaign, isLotteryExcelPending } from '../domain/loteriaExcelPending';
import { buildRecoverableDraftKey, useRecoverableDraft } from '../../../hooks/useRecoverableDraft';
import {
  inputClass,
  labelClass,
  textareaClass,
  money,
  nowIso,
  LOTERIA_HELP_SECTIONS,
  type WorkspaceSection,
  renderTemplate,
  plainTextToHtml,
  isValidEmail,
  normalizeSearch,
  employeeScore,
  createRequestId,
  buildLotteryAdministrationWorkbook,
  buildCampaignWorkbook,
  exportCampaign,
  stockTone,
} from './loteriaPage.utils';
import { MetricCard, StepCard, SectionShell, SaveState, SummaryPill, LotteryPhaseNav } from './loteriaPage.helpers';
import { LoteriaParticipantsTable, LoteriaTrackingTable } from './LoteriaRequestsTables';
import { LoteriaArqueos } from './LoteriaArqueos';
import { LoteriaHistoricalPanel } from './LoteriaHistoricalPanel';

export function LoteriaPage() {
  const campaign = useLoteriaStore((state) => state.campaign);
  const load = useLoteriaStore((state) => state.load);
  const saveCampaign = useLoteriaStore((state) => state.saveCampaign);
  const startNextCampaign = useLoteriaStore((state) => state.startNextCampaign);
  const employees = useEmployeeStore((state) => state.employees);
  const rutaExportacionLoteria = useConfiguracionStore((state) => state.rutaExportacionLoteria);
  const loadConfiguracion = useConfiguracionStore((state) => state.load);
  const loadEmployees = useEmployeeStore((state) => state.load);

  const [draft, setDraft] = useState(campaign);
  const [activeSection, setActiveSection] = useState<WorkspaceSection | null>(null);
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'todos' | 'pagados' | 'pendientes'>('todos');
  const [participantSearch, setParticipantSearch] = useState('');
  const [showExternalForm, setShowExternalForm] = useState(false);
  const [externalName, setExternalName] = useState('');
  const [externalEmail, setExternalEmail] = useState('');
  const [externalContact, setExternalContact] = useState('');
  const [message, setMessage] = useState('');
  const [excelPending, setExcelPending] = useState(false);
  const [remoteConflict, setRemoteConflict] = useState(false);
  const [workflowSaving, setWorkflowSaving] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const [cashSaving, setCashSaving] = useState(false);
  const draftSavingRef = useRef(false);
  const [openingCampaign, setOpeningCampaign] = useState(false);
  const { confirm: confirmCampaign, dialogNode: campaignDialogNode } = useAppDialog();
  const [excelSyncing, setExcelSyncing] = useState(false);
  const previousSavedCampaign = useRef(campaign);
  const campaignBusy = draftSaving || cashSaving || workflowSaving || openingCampaign || excelSyncing;

  useEffect(() => {
    load();
    loadEmployees();
    loadConfiguracion();
  }, [load, loadEmployees, loadConfiguracion]);
  useEffect(() => {
    const previousSaved = previousSavedCampaign.current;
    if (hasLotteryRemoteConflict(draft, previousSaved, campaign)) {
      setRemoteConflict(true);
    }
    // Capturar el valor previo antes de actualizar la referencia. El updater
    // de React puede ejecutarse después de terminar este efecto.
    setDraft((current) => reconcileLotteryDraft(current, previousSaved, campaign));
    previousSavedCampaign.current = campaign;
    // Se examina el borrador al llegar una nueva revisión compartida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign]);
  useEffect(() => {
    let active = true;
    void isAutomaticExcelEnabled().then(enabled => {
      if (active) setExcelPending(enabled && isLotteryExcelPending(window.localStorage, campaign.year));
    });
    return () => { active = false; };
  }, [campaign.year]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(campaign), [campaign, draft]);
  useEffect(() => { if (!dirty) setRemoteConflict(false); }, [dirty]);
  const recoveryKey = buildRecoverableDraftKey('loteria', String(draft.year));
  const { clearDraft: clearRecoveryDraft, dialogNode: recoveryDialogNode } = useRecoverableDraft({
    currentValue: draft,
    initialValue: campaign,
    onRecover: setDraft,
    storageKey: recoveryKey,
  });
  const { dialogNode: unsavedDialogNode } = useUnsavedChanges({
    currentValue: draft,
    initialValue: campaign,
    onDiscard: () => setDraft(campaign),
  });
  const orderedTotal = lotteryOrderedCount(draft);
  const requestedTotal = lotteryRequestedCount(draft);
  const availableTotal = lotteryAvailableCount(draft);
  const availableNumero1 = lotteryAvailableCountByNumber(draft, 1);
  const availableNumero2 = lotteryAvailableCountByNumber(draft, 2);
  const requestedNumero1 = lotteryRequestedCountByNumber(draft, 1);
  const requestedNumero2 = lotteryRequestedCountByNumber(draft, 2);
  const paid = lotteryPaidTotal(draft);
  const cash = lotteryCashOnHand(draft);
  const bizum = lotteryBizumTotal(draft);
  const transferencias = lotteryTransferTotal(draft);
  const pendingAmount = lotteryPendingPaymentAmount(draft);

  const septemberDone = draft.workflow.loteroAvisado && draft.workflow.encargoConfirmado;
  const octoberDone = draft.workflow.participantesPreparados && draft.workflow.avisoPersonasEnviado;
  const seguimientoDone = draft.workflow.seguimientoFinalizado;
  const cierreDone = draft.workflow.campanaCerrada;

  const recommendedStep = useMemo(() => {
    if (!septemberDone) {
      return {
        section: 'septiembre' as WorkspaceSection,
        eyebrow: 'Siguiente acción recomendada',
        title: 'Preparar y confirmar el encargo',
        detail: 'Completa números, cantidades y datos del lotero. Cuando el encargo esté confirmado, el flujo avanzará a participantes.',
        action: 'Abrir encargo de septiembre',
      };
    }
    if (!octoberDone) {
      return {
        section: 'octubre' as WorkspaceSection,
        eyebrow: 'Siguiente acción recomendada',
        title: 'Preparar participantes y enviar el aviso',
        detail: `${draft.requests.length} participantes actualmente en campaña. Revisa cantidades y deja constancia del aviso por CCO.`,
        action: 'Abrir participantes de octubre',
      };
    }
    if (!seguimientoDone) {
      const detail = availableNumero1 < 0 || availableNumero2 < 0
        ? 'Hay más décimos solicitados que encargados en alguno de los números. Corrige las cantidades antes de cerrar.'
        : pendingAmount > 0
          ? `Quedan ${money(pendingAmount)} pendientes de cobro. Registra los pagos antes del cierre.`
          : 'Inicia el seguimiento y registra los cobros por Bizum o efectivo.';
      return {
        section: 'seguimiento' as WorkspaceSection,
        eyebrow: 'Siguiente acción recomendada',
        title: 'Revisar décimos y cobros',
        detail,
        action: 'Abrir seguimiento',
      };
    }
    if (!cierreDone) {
      return {
        section: 'cierre' as WorkspaceSection,
        eyebrow: 'Siguiente acción recomendada',
        title: 'Cuadrar y cerrar la campaña',
        detail: pendingAmount > 0 || availableNumero1 < 0 || availableNumero2 < 0
          ? 'Hay importes pendientes o un descuadre de décimos. Revísalos y, si procede, cierra expresamente la campaña dejando constancia en el resumen.'
          : 'Revisa el resumen final y confirma el cierre de la campaña.',
        action: 'Abrir cierre',
      };
    }
    return {
      section: 'cierre' as WorkspaceSection,
      eyebrow: 'Campaña completada',
      title: `Lotería ${draft.year} cerrada`,
      detail: 'La campaña está cerrada. Puedes revisar el cuadre final o exportar el Excel cuando lo necesites.',
      action: 'Ver cierre y resumen',
    };
  }, [availableNumero1, availableNumero2, cierreDone, draft.requests.length, draft.year, octoberDone, pendingAmount, septemberDone, seguimientoDone]);

  const loteroMailPreview = useMemo(() => renderTemplate(draft.loteroEmailBody, {
    lotero: draft.lotero.nombre || 'nombre del lotero',
    year: String(draft.year),
    numero1: draft.numero1 || 'número 1',
    numero2: draft.numero2 || 'número 2',
    decimos_numero1: String(draft.decimosNumero1),
    decimos_numero2: String(draft.decimosNumero2),
    precio: draft.precioDecimo.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  }), [draft]);

  const participantesMailPreview = useMemo(() => renderTemplate(draft.participantesEmailBody, {
    year: String(draft.year),
    numero1: draft.numero1 || 'número 1',
    numero2: draft.numero2 || 'número 2',
    precio: draft.precioDecimo.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  }), [draft]);

  const employeeSuggestions = useMemo(() => {
    if (normalizeSearch(participantSearch).length < 2) return [];
    return employees
      .filter((employee) => !employee.deletedAt && employee.nombreApellidos.trim())
      .map((employee) => ({ employee, score: employeeScore(employee, participantSearch) }))
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score || left.employee.nombreApellidos.localeCompare(right.employee.nombreApellidos, 'es'))
      .slice(0, 8);
  }, [employees, participantSearch]);

  // Mantener cada fila en la sección de pago del último guardado mientras se editan sus datos.
  // Al guardar, campaign se actualiza y se aplica la nueva ordenación y los filtros.
  const savedPayments = useMemo(
    () => new Map(campaign.requests.map((request) => [request.id, request])),
    [campaign.requests],
  );
  const filteredRequests = useMemo(() => {
    const needle = normalizeSearch(search);
    return draft.requests.filter((request) => {
      if (request.decimosNumero1 <= 0 && request.decimosNumero2 <= 0) return false;
      const haystack = normalizeSearch(`${request.nombre} ${request.empleado ?? ''} ${request.email} ${request.contactoObservaciones}`);
      const matchesSearch = !needle || haystack.includes(needle);
      const savedPaid = savedPayments.get(request.id)?.pagado ?? request.pagado;
      const matchesPayment = paymentFilter === 'todos' || (paymentFilter === 'pagados' ? savedPaid : !savedPaid);
      return matchesSearch && matchesPayment;
    });
  }, [draft.requests, paymentFilter, savedPayments, search]);

  const syncExcel = async (saved: LotteryCampaign): Promise<boolean> => {
    if (!await isAutomaticExcelEnabled()) {
      setExcelPending(false);
      return false;
    }
    setExcelSyncing(true);
    try {
      const result = await exportSavedLotteryCampaign(saved.year, window.localStorage, async () => {
        if (!window.traccion?.saveLoteriaCampaignExcel) {
          return { ok: false, message: 'El Excel automático solo está disponible en la aplicación de escritorio.' };
        }
        const workbook = await buildCampaignWorkbook(saved);
        return window.traccion.saveLoteriaCampaignExcel({
          year: saved.year, directoryTemplate: rutaExportacionLoteria,
          fileName: workbook.fileName, buffer: workbook.buffer,
        });
      });
      setExcelPending(isLotteryExcelPending(window.localStorage, saved.year));
      setMessage(result.ok ? 'Excel de campaña actualizado.' : `No se ha podido actualizar el Excel: ${result.message}. Puedes reintentar sin volver a guardar en SQLite.`);
      return result.ok;
    } finally { setExcelSyncing(false); }
  };

  const persist = async () => {
    if (remoteConflict) {
      setMessage('Otro usuario ha actualizado la campaña. Conserva una copia de tus cambios antes de descartar el borrador y cargar la versión compartida.');
      return;
    }
    if (!dirty || campaignBusy || draftSavingRef.current) return;
    draftSavingRef.current = true;
    setDraftSaving(true);
    try {
      const result = await saveCampaign(draft);
      if (!result.ok) {
        setMessage(result.message || 'No se ha podido guardar la campaña.');
        return;
      }

      clearRecoveryDraft();
      setMessage('Cambios de Lotería guardados.');
      const ok = await syncExcel(draft);
      if (ok) setMessage('Cambios de Lotería guardados. Excel de campaña actualizado.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se ha podido guardar la campaña.');
    } finally {
      draftSavingRef.current = false;
      setDraftSaving(false);
    }
  };

  const saveCashRecords = async (next: LotteryCampaign, success: string): Promise<boolean> => {
    if (dirty || campaignBusy || draftSavingRef.current || remoteConflict) {
      setMessage('Guarda primero los cambios pendientes de Lotería antes de registrar movimientos o arqueos.');
      return false;
    }
    setCashSaving(true);
    try {
      const result = await saveCampaign(next);
      setMessage(result.ok ? success : result.message);
      if (result.ok) {
        clearRecoveryDraft();
        const ok = await syncExcel(next);
        if (ok) setMessage(`${success} Excel de campaña actualizado.`);
      }
      return result.ok;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Error al guardar el arqueo.');
      return false;
    } finally {
      setCashSaving(false);
    }
  };

  const updateDraft = (updater: (current: LotteryCampaign) => LotteryCampaign) => {
    setDraft((current) => updater(current));
  };

  const setWorkflowFlag = (key: keyof LotteryCampaign['workflow'], value: boolean) => {
    updateDraft((current) => ({ ...current, workflow: { ...current.workflow, [key]: value } }));
  };

  const setSeptemberReviewed = async (checked: boolean) => {
    if (campaignBusy || draftSavingRef.current || remoteConflict) return;
    const previous = draft;
    const next: LotteryCampaign = {
      ...draft,
      workflow: {
        ...draft.workflow,
        loteroAvisado: checked,
        encargoConfirmado: checked,
      },
    };
    setWorkflowSaving(true);
    try {
      setDraft(next);
      const result = await saveCampaign(next);
      if (!result.ok) {
        setDraft(previous);
        setMessage(result.message || 'No se ha podido guardar la revisión de septiembre.');
        return;
      }
      clearRecoveryDraft();
      setMessage(checked ? 'Septiembre revisado. Ya puedes trabajar sobre octubre.' : 'Septiembre vuelve a quedar pendiente.');
    } catch (error) {
      setDraft(previous);
      setMessage(error instanceof Error ? error.message : 'No se ha podido guardar la revisión de septiembre.');
    } finally {
      setWorkflowSaving(false);
    }
  };


  const setOctoberReviewed = async (checked: boolean) => {
    if (campaignBusy || draftSavingRef.current || remoteConflict) return;
    const previous = draft;
    const next: LotteryCampaign = {
      ...draft,
      workflow: {
        ...draft.workflow,
        participantesPreparados: checked,
        avisoPersonasEnviado: checked,
      },
    };
    setWorkflowSaving(true);
    try {
      setDraft(next);
      const result = await saveCampaign(next);
      if (!result.ok) {
        setDraft(previous);
        setMessage(result.message || 'No se ha podido guardar la revisión de octubre.');
        return;
      }
      clearRecoveryDraft();
      setMessage(checked ? 'Octubre revisado. Puedes seguir incorporando participantes.' : 'Octubre vuelve a quedar pendiente.');
    } catch (error) {
      setDraft(previous);
      setMessage(error instanceof Error ? error.message : 'No se ha podido guardar la revisión de octubre.');
    } finally {
      setWorkflowSaving(false);
    }
  };

  const saveWorkflowReview = async (next: LotteryCampaign, success: string): Promise<void> => {
    if (campaignBusy || draftSavingRef.current || remoteConflict) {
      setMessage('No es posible modificar el cierre mientras hay otro guardado pendiente o un conflicto entre equipos.');
      return;
    }
    setWorkflowSaving(true);
    try {
      const result = await saveCampaign(next);
      if (!result.ok) {
        setMessage(result.message || 'No se ha podido guardar el estado de la campaña.');
        return;
      }
      setDraft(next);
      clearRecoveryDraft();
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se ha podido actualizar el flujo de Lotería.');
    } finally {
      setWorkflowSaving(false);
    }
  };

  const setSeguimientoReviewed = async (checked: boolean) => {
    if (!checked && draft.workflow.campanaCerrada) {
      setMessage('Reabre primero el paso 4 antes de volver a marcar el seguimiento como pendiente.');
      return;
    }
    const next: LotteryCampaign = {
      ...draft,
      workflow: {
        ...draft.workflow,
        seguimientoIniciado: checked ? true : draft.workflow.seguimientoIniciado,
        seguimientoFinalizado: checked,
      },
    };
    await saveWorkflowReview(next, checked ? 'Paso 3 · Seguimiento revisado y guardado.' : 'Paso 3 · Seguimiento vuelve a estar pendiente.');
  };

  const setCampaignClosed = async (value: boolean) => {
    if (campaignBusy || draftSavingRef.current || remoteConflict) return;
    if (value && !draft.workflow.seguimientoFinalizado) {
      setMessage('Marca primero el paso 3 · Seguimiento como revisado.');
      return;
    }
    if (value) {
      const warnings: string[] = [];
      const available1 = lotteryAvailableCountByNumber(draft, 1);
      const available2 = lotteryAvailableCountByNumber(draft, 2);
      if (available1 < 0 || available2 < 0) warnings.push('Hay más décimos solicitados que encargados en alguno de los números.');
      const pending = lotteryPendingPaymentAmount(draft);
      if (pending > 0) warnings.push(`Quedan ${money(pending)} pendientes de cobro.`);
      const message = warnings.length
        ? `¿Cerrar la campaña ${draft.year} con estas incidencias?\\n\\n${warnings.join('\\n')}\\n\\nSe conservarán los registros y las cantidades pendientes en el histórico.`
        : `¿Confirmar el cierre de la campaña de Lotería ${draft.year}? Los registros y arqueos quedarán guardados por ejercicio.`;
      const confirmed = await confirmCampaign(message, { title: 'Cerrar campaña de Lotería', confirmLabel: 'Cerrar campaña', cancelLabel: 'Cancelar' });
      if (!confirmed) return;
    }
    const next: LotteryCampaign = { ...draft, workflow: { ...draft.workflow, campanaCerrada: value } };
    await saveWorkflowReview(next, value ? `Campaña ${draft.year} cerrada y guardada. Puedes abrir ${draft.year + 1} cuando lo necesites.` : 'Campaña reabierta y guardada.');
  };

  const openNextCampaign = async () => {
    if (campaignBusy || draftSavingRef.current) return;
    if (dirty || remoteConflict) {
      setMessage('Guarda o descarta los cambios pendientes antes de abrir otra campaña.');
      return;
    }
    const confirmed = await confirmCampaign(
      `¿Abrir la campaña de Lotería ${draft.year + 1}?\\n\\nSe creará con los pasos pendientes y sin participantes, pagos ni arqueos. La campaña ${draft.year} permanecerá guardada en el histórico.`,
      { title: 'Nueva campaña de Lotería', confirmLabel: `Abrir campaña ${draft.year + 1}`, cancelLabel: 'Cancelar' },
    );
    if (!confirmed) return;
    setOpeningCampaign(true);
    try {
      const result = await startNextCampaign();
      setMessage(result.message);
      if (result.ok) {
        clearRecoveryDraft();
        setActiveSection(null);
        setSearch('');
        setPaymentFilter('todos');
        setParticipantSearch('');
      }
    } finally {
      setOpeningCampaign(false);
    }
  };

  const updateRequest = (id: string, patch: Partial<LotteryRequest>) => {
    updateDraft((current) => ({
      ...current,
      requests: current.requests.map((request) => request.id === id ? { ...request, ...patch, updatedAt: nowIso() } : request),
    }));
  };

  const addEmployeeParticipant = (employee: Employee) => {
    if (draft.requests.some((request) => request.empleado === employee.empleado)) {
      setMessage(`${employee.nombreApellidos} ya está en la lista de Lotería.`);
      return;
    }
    const now = nowIso();
    updateDraft((current) => ({
      ...current,
      requests: [...current.requests, {
        id: createRequestId(),
        nombre: employee.nombreApellidos,
        email: '',
        empleado: employee.empleado,
        externa: false,
        contactoObservaciones: '',
        decimosNumero1: 0,
        decimosNumero2: 0,
        pagado: false,
        fechaPago: null,
        formaPago: 'efectivo',
        observacionesPago: '',
        createdAt: now,
        updatedAt: now,
      }],
    }));
    setParticipantSearch('');
    setMessage(`${employee.nombreApellidos} añadido a la campaña.`);
  };

  const addExternalParticipant = () => {
    const name = externalName.trim();
    if (!name) {
      setMessage('Indica el nombre de la persona externa.');
      return;
    }
    const now = nowIso();
    updateDraft((current) => ({
      ...current,
      requests: [...current.requests, {
        id: createRequestId(),
        nombre: name,
        email: externalEmail.trim(),
        empleado: null,
        externa: true,
        contactoObservaciones: externalContact.trim(),
        decimosNumero1: 0,
        decimosNumero2: 0,
        pagado: false,
        fechaPago: null,
        formaPago: 'efectivo',
        observacionesPago: '',
        createdAt: now,
        updatedAt: now,
      }],
    }));
    setExternalName('');
    setExternalEmail('');
    setExternalContact('');
    setShowExternalForm(false);
    setMessage(`${name} añadido como persona externa.`);
  };

  const removePerson = (id: string) => {
    updateDraft((current) => ({
      ...current,
      requests: current.requests.filter((request) => request.id !== id),
    }));
  };

  const togglePaid = (request: LotteryRequest) => {
    updateRequest(request.id, {
      pagado: !request.pagado,
      fechaPago: request.pagado ? null : nowIso(),
      formaPago: request.formaPago || 'efectivo',
    });
  };

  const copyToClipboard = async (text: string, successMessage: string) => {
    if (!navigator.clipboard?.writeText) {
      setMessage('Tu navegador no permite copiar automáticamente al portapapeles.');
      return;
    }
    await navigator.clipboard.writeText(text);
    setMessage(successMessage);
  };

  const generateLoteroOutlookDraft = async () => {
    if (!isValidEmail(draft.lotero.email)) {
      setMessage('Introduce un email válido del lotero antes de generar el correo.');
      return;
    }
    const api = window.traccion?.createOutlookDraft;
    if (!api) {
      setMessage('La generación de borradores de Outlook solo está disponible en la aplicación de escritorio.');
      return;
    }

    try {
      const administrationWorkbook = await buildLotteryAdministrationWorkbook(draft, employees);
      const result = await api({
        subject: draft.loteroEmailSubject,
        html: plainTextToHtml(loteroMailPreview),
        to: [draft.lotero.email.trim()],
        cc: [],
        bcc: [],
        attachments: [{
          fileName: administrationWorkbook.fileName,
          buffer: administrationWorkbook.buffer,
        }],
      });
      setMessage(
        result.ok
          ? `${result.message} Excel adjunto generado del 1 al ${administrationWorkbook.maxEmployeeNumber}.`
          : result.message,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se ha podido generar el Excel de Administración.');
    }
  };

  const generateParticipantsOutlookDraft = async () => {
    if (draft.requests.length === 0) {
      setMessage('Da de alta al menos una persona antes de generar el correo.');
      return;
    }
    const missingEmails = draft.requests.filter((request) => !isValidEmail(request.email));
    if (missingEmails.length > 0) {
      setMessage(`Faltan o no son válidos ${missingEmails.length} emails. Complétalos antes de generar el correo.`);
      return;
    }
    const api = window.traccion?.createOutlookDraft;
    if (!api) {
      setMessage('La generación de borradores de Outlook solo está disponible en la aplicación de escritorio.');
      return;
    }
    const bcc = Array.from(new Set(draft.requests.map((request) => request.email.trim().toLowerCase())));
    const result = await api({
      subject: draft.participantesEmailSubject,
      html: plainTextToHtml(participantesMailPreview),
      to: [],
      cc: [],
      bcc,
      attachments: [],
    });
    setMessage(result.message);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Lotería"
        helpSections={LOTERIA_HELP_SECTIONS}
        helpSubtitle="Guía rápida del encargo, participantes, seguimiento de pagos, existencias y cierre anual."
        status={<SaveState dirty={dirty} message={message} />}
        actions={
          <>
            <span className="inline-flex h-10 items-center rounded-xl border border-metro-red/40 bg-metro-red/10 px-3 text-xs font-extrabold text-red-200">Lotería {draft.year}</span>
            <ActionButton icon={Save} iconOnly={false} onClick={() => void persist()} disabled={!dirty || remoteConflict || campaignBusy} loading={draftSaving} variant="save">Guardar campaña</ActionButton>
            {cierreDone && <ActionButton icon={Plus} iconOnly={false} onClick={() => void openNextCampaign()} disabled={dirty || remoteConflict || campaignBusy} variant="add">{openingCampaign ? 'Abriendo campaña…' : `Nueva campaña ${draft.year + 1}`}</ActionButton>}
            <ActionButton icon={Download} iconOnly={false} onClick={() => void exportCampaign(draft)} variant="excel">Exportar Excel</ActionButton>
            {excelPending && <ActionButton icon={Download} iconOnly={false} onClick={() => void syncExcel(campaign)} disabled={dirty || remoteConflict || campaignBusy} variant="secondary">{excelSyncing ? 'Actualizando Excel…' : 'Reintentar Excel pendiente'}</ActionButton>}
          </>
        }
      />

      {activeSection === null ? (
        <div className="space-y-4">
          <section className="rounded-2xl border border-metro-border bg-metro-panel p-4 shadow-sm">
            <div className="mb-3">
              <h3 className="text-sm font-extrabold text-metro-text">Campaña {draft.year}</h3>
              <p className="mt-1 text-xs text-metro-muted">Sigue el recorrido de izquierda a derecha. Puedes entrar en cualquier fase, pero la app te indica cuál conviene completar ahora.</p>
            </div>
            <div className="grid gap-2 lg:grid-cols-4">
              <StepCard active={recommendedStep.section === 'septiembre'} done={septemberDone} icon={CalendarDays} month="1 · Septiembre" title="Encargo" detail={septemberDone ? 'Encargo preparado y confirmado.' : 'Números, cantidades y lotero.'} onClick={() => setActiveSection('septiembre')} reviewed={septemberDone} reviewDisabled={campaignBusy || remoteConflict} onReviewChange={(checked) => void setSeptemberReviewed(checked)} />
              <StepCard active={recommendedStep.section === 'octubre'} done={octoberDone} icon={UserRoundPlus} month="2 · Octubre" title="Participantes" detail={octoberDone ? 'Participantes preparados y avisados.' : 'Altas, cantidades y aviso CCO.'} onClick={() => setActiveSection('octubre')} reviewed={octoberDone} reviewDisabled={campaignBusy || remoteConflict} onReviewChange={(checked) => void setOctoberReviewed(checked)} />
              <StepCard active={recommendedStep.section === 'seguimiento'} done={seguimientoDone} icon={Euro} month="3 · Seguimiento" title="Cobros" detail={seguimientoDone ? 'Seguimiento revisado.' : pendingAmount > 0 ? `${money(pendingAmount)} pendientes de cobro.` : 'Décimos y pagos por revisar.'} onClick={() => setActiveSection('seguimiento')} reviewed={seguimientoDone} reviewDisabled={campaignBusy || remoteConflict} onReviewChange={(checked) => void setSeguimientoReviewed(checked)} reviewLabel="Seguimiento revisado" />
              <StepCard active={recommendedStep.section === 'cierre'} done={cierreDone} icon={ClipboardCheck} month="4 · Cierre" title="Cuadre" detail={cierreDone ? 'Campaña cerrada.' : 'Sobrantes, caja y cierre final.'} onClick={() => setActiveSection('cierre')} reviewed={cierreDone} reviewDisabled={campaignBusy || remoteConflict} onReviewChange={(checked) => void setCampaignClosed(checked)} reviewLabel="Campaña cerrada" />
            </div>
          </section>

          <section className="rounded-2xl border border-metro-red/45 bg-metro-red/[0.07] p-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-3xl">
                <p className="text-xs font-extrabold uppercase tracking-wide text-red-300">{recommendedStep.eyebrow}</p>
                <h3 className="mt-1 text-lg font-extrabold text-metro-text">{recommendedStep.title}</h3>
                <p className="mt-1 text-sm leading-6 text-metro-secondary">{recommendedStep.detail}</p>
              </div>
              <ActionButton icon={ArrowRight} iconOnly={false} onClick={() => setActiveSection(recommendedStep.section)} variant="primary">{recommendedStep.action}</ActionButton>
            </div>
          </section>

          <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard icon={UserRound} label="Participantes" value={String(draft.requests.length)} detail={`${requestedTotal} décimos solicitados`} />
            <MetricCard icon={Ticket} label="Disponibles" value={String(availableTotal)} detail={`${orderedTotal} encargados`} />
            <MetricCard icon={CircleDollarSign} label="Pendiente de cobro" value={money(pendingAmount)} detail={pendingAmount > 0 ? 'Requiere seguimiento' : 'Cobros al día'} />
            <MetricCard icon={Euro} label="Cobrado" value={money(paid)} detail={`${money(cash)} efectivo · ${money(bizum)} Bizum · ${money(transferencias)} transferencias`} />
            <div className="flex justify-start"><ActionButton icon={CircleDollarSign} iconOnly={false} onClick={() => setActiveSection('arqueos')} variant="secondary">Arqueos de caja fuerte · {(draft.cashArqueos ?? []).length} cierres</ActionButton></div>
            {recoveryDialogNode}
      {unsavedDialogNode}
    </section>
        </div>
      ) : (
        <LotteryPhaseNav activeSection={activeSection} year={draft.year} onChange={setActiveSection} disabled={campaignBusy} />
      )}

      {activeSection === 'septiembre' ? (
        <SectionShell
          title="Septiembre · Encargo al lotero"
          subtitle="Define los números, la cantidad encargada de cada uno y prepara el correo de septiembre."
        >
          <div className="grid gap-3 xl:grid-cols-[1.05fr_0.95fr]">
            <div className="space-y-4">
              <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
                <h4 className="mb-3 text-xs font-extrabold text-metro-text">Configuración del encargo</h4>
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                  <label><span className={labelClass}>Número 1</span><input className={inputClass} value={draft.numero1} onChange={(e) => updateDraft((current) => ({ ...current, numero1: e.target.value }))} /></label>
                  <label><span className={labelClass}>Décimos nº 1</span><input className={inputClass} min="0" step="1" type="number" value={draft.decimosNumero1} onChange={(e) => updateDraft((current) => ({ ...current, decimosNumero1: Math.max(0, Number(e.target.value)) }))} /></label>
                  <label><span className={labelClass}>Número 2</span><input className={inputClass} value={draft.numero2} onChange={(e) => updateDraft((current) => ({ ...current, numero2: e.target.value }))} /></label>
                  <label><span className={labelClass}>Décimos nº 2</span><input className={inputClass} min="0" step="1" type="number" value={draft.decimosNumero2} onChange={(e) => updateDraft((current) => ({ ...current, decimosNumero2: Math.max(0, Number(e.target.value)) }))} /></label>
                  <label><span className={labelClass}>Precio por décimo</span><input className={inputClass} min="0" step="0.01" type="number" value={draft.precioDecimo} onChange={(e) => updateDraft((current) => ({ ...current, precioDecimo: Math.max(0, Number(e.target.value)) }))} /></label>
                  <SummaryPill label="Campaña automática" value={String(draft.year)} />
                  <SummaryPill label="Encargados total" value={String(orderedTotal)} />
                  <SummaryPill label="Disponibles" value={String(availableTotal)} tone={stockTone(availableTotal)} />
                </div>
              </div>

              <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-metro-text">Datos del lotero</h4>
                  <div className="flex flex-wrap gap-3 text-xs text-metro-muted">
                    <label className="inline-flex items-center gap-2"><input checked={draft.workflow.loteroAvisado} onChange={(e) => setWorkflowFlag('loteroAvisado', e.target.checked)} type="checkbox" />Lotero avisado</label>
                    <label className="inline-flex items-center gap-2"><input checked={draft.workflow.encargoConfirmado} onChange={(e) => setWorkflowFlag('encargoConfirmado', e.target.checked)} type="checkbox" />Encargo confirmado</label>
                  </div>
                </div>
                <div className="grid gap-2 md:grid-cols-3">
                  <label><span className={labelClass}>Nombre</span><input className={inputClass} value={draft.lotero.nombre} onChange={(e) => updateDraft((current) => ({ ...current, lotero: { ...current.lotero, nombre: e.target.value } }))} /></label>
                  <label><span className={labelClass}>Email</span><input className={inputClass} type="email" value={draft.lotero.email} onChange={(e) => updateDraft((current) => ({ ...current, lotero: { ...current.lotero, email: e.target.value } }))} /></label>
                  <label><span className={labelClass}>Teléfono</span><input className={inputClass} value={draft.lotero.telefono} onChange={(e) => updateDraft((current) => ({ ...current, lotero: { ...current.lotero, telefono: e.target.value } }))} /></label>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-metro-text">Plantilla de email al lotero</h4>
                <div className="flex gap-2">
                  <ActionButton icon={Copy} iconOnly={false} onClick={() => void copyToClipboard(`${draft.loteroEmailSubject}\n\n${loteroMailPreview}`, 'Correo al lotero copiado.')} size="sm" variant="duplicate">Copiar</ActionButton>
                  <ActionButton icon={Mail} iconOnly={false} onClick={() => void generateLoteroOutlookDraft()} size="sm" variant="outlook">Generar Outlook</ActionButton>
                </div>
              </div>
              <div className="space-y-2">
                <label><span className={labelClass}>Asunto</span><input className={inputClass} value={draft.loteroEmailSubject} onChange={(e) => updateDraft((current) => ({ ...current, loteroEmailSubject: e.target.value }))} /></label>
                <label><span className={labelClass}>Mensaje</span><textarea className={textareaClass} value={draft.loteroEmailBody} onChange={(e) => updateDraft((current) => ({ ...current, loteroEmailBody: e.target.value }))} /></label>
                <div className="rounded-xl border border-dashed border-metro-border bg-metro-panel p-3">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-metro-muted">Vista previa</p>
                  <p className="text-xs font-bold text-metro-text">{draft.loteroEmailSubject}</p>
                  <pre className="mt-2 whitespace-pre-wrap text-xs leading-5 text-metro-secondary">{loteroMailPreview}</pre>
                </div>
              </div>
            </div>
          </div>
        </SectionShell>
      ) : null}

      {activeSection === 'octubre' ? (
        <SectionShell
          title="Octubre · Alta y aviso a participantes"
          subtitle="Busca personas de Plantilla por nº de empleado, nombre o apellidos. Si no existen, dales de alta solo para esta campaña."
        >
          <div className="space-y-4">
            <div className="grid gap-3 xl:grid-cols-[0.9fr_1.1fr]">
              <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-metro-text">Alta de participantes</h4>
                    <p className="mt-1 text-xs text-metro-muted">La búsqueda consulta directamente la Plantilla actual.</p>
                  </div>
                  <ActionButton icon={UserRoundPlus} iconOnly={false} onClick={() => setShowExternalForm((value) => !value)} size="sm" variant="secondary">Persona externa</ActionButton>
                </div>

                <div className="relative">
                  <Search className="absolute left-2.5 top-2 text-metro-muted" size={14} />
                  <input className={`${inputClass} pl-8`} placeholder="Nº empleado, nombre o apellidos" value={participantSearch} onChange={(e) => setParticipantSearch(e.target.value)} />
                </div>

                {employeeSuggestions.length > 0 ? (
                  <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-metro-border bg-metro-panel p-1">
                    {employeeSuggestions.map(({ employee }) => (
                      <button className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-metro-raised" key={employee.empleado} onClick={() => addEmployeeParticipant(employee)} type="button">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-metro-text">{employee.nombreApellidos}</p>
                          <p className="text-xs text-metro-muted">Empleado {employee.empleado}</p>
                        </div>
                        <Plus className="shrink-0 text-red-300" size={15} />
                      </button>
                    ))}
                  </div>
                ) : participantSearch.trim().length >= 2 ? (
                  <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2 text-xs text-amber-100">
                    No encuentro coincidencias claras. Puedes probar solo con el apellido o usar “Persona externa”.
                  </div>
                ) : null}

                {showExternalForm ? (
                  <div className="mt-3 rounded-xl border border-metro-red/40 bg-metro-panel p-3">
                    <div className="mb-2 flex items-center gap-2"><UserRoundPlus size={15} className="text-red-300" /><h5 className="text-xs font-extrabold text-metro-text">Alta solo en Lotería</h5></div>
                    <div className="grid gap-2 md:grid-cols-2">
                      <label className="md:col-span-2"><span className={labelClass}>Nombre y apellidos</span><input className={inputClass} value={externalName} onChange={(e) => setExternalName(e.target.value)} /></label>
                      <label><span className={labelClass}>Email</span><input className={inputClass} placeholder="Opcional hasta el envío" type="email" value={externalEmail} onChange={(e) => setExternalEmail(e.target.value)} /></label>
                      <label><span className={labelClass}>Contacto / nota</span><input className={inputClass} placeholder="Teléfono, jubilado, compromiso…" value={externalContact} onChange={(e) => setExternalContact(e.target.value)} /></label>
                    </div>
                    <div className="mt-2 flex justify-end"><ActionButton icon={Plus} iconOnly={false} onClick={addExternalParticipant} size="sm" variant="add">Añadir externa</ActionButton></div>
                  </div>
                ) : null}
              </div>

              <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-metro-text">Aviso a participantes</h4>
                    <p className="mt-1 text-xs text-metro-muted">Outlook coloca todas las direcciones en CCO para que no sean visibles entre sí.</p>
                  </div>
                  <ActionButton icon={Mail} iconOnly={false} onClick={() => void generateParticipantsOutlookDraft()} size="sm" variant="outlook">Generar correo CCO</ActionButton>
                </div>
                <div className="space-y-2">
                  <label><span className={labelClass}>Asunto</span><input className={inputClass} value={draft.participantesEmailSubject} onChange={(e) => updateDraft((current) => ({ ...current, participantesEmailSubject: e.target.value }))} /></label>
                  <label><span className={labelClass}>Mensaje</span><textarea className={textareaClass} value={draft.participantesEmailBody} onChange={(e) => updateDraft((current) => ({ ...current, participantesEmailBody: e.target.value }))} /></label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <SummaryPill label="Participantes" value={String(draft.requests.length)} />
                    <SummaryPill label="Emails válidos" value={String(draft.requests.filter((request) => isValidEmail(request.email)).length)} tone={draft.requests.length > 0 && draft.requests.every((request) => isValidEmail(request.email)) ? 'good' : 'alert'} />
                    <SummaryPill label="Sin email" value={String(draft.requests.filter((request) => !isValidEmail(request.email)).length)} tone={draft.requests.every((request) => isValidEmail(request.email)) ? 'good' : 'alert'} />
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1 text-xs text-metro-muted">
                    <label className="inline-flex items-center gap-2"><input checked={draft.workflow.participantesPreparados} onChange={(e) => setWorkflowFlag('participantesPreparados', e.target.checked)} type="checkbox" />Lista preparada</label>
                    <label className="inline-flex items-center gap-2"><input checked={draft.workflow.avisoPersonasEnviado} onChange={(e) => setWorkflowFlag('avisoPersonasEnviado', e.target.checked)} type="checkbox" />Aviso enviado</label>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2"><UserRound size={15} className="text-red-300" /><h4 className="text-xs font-extrabold text-metro-text">Personas de la campaña</h4></div>
              </div>
              <div className="mb-2 grid gap-2 sm:grid-cols-3">
                <SummaryPill label={`Disponible ${draft.numero1 || 'Nº 1'}`} value={String(availableNumero1)} tone={stockTone(availableNumero1)} />
                <SummaryPill label={`Disponible ${draft.numero2 || 'Nº 2'}`} value={String(availableNumero2)} tone={stockTone(availableNumero2)} />
                <SummaryPill label="Disponible total" value={String(availableTotal)} tone={stockTone(availableTotal)} />
              </div>
              <LoteriaParticipantsTable
                campaign={draft}
                requests={draft.requests}
                onUpdate={updateRequest}
                onRemove={removePerson}
              />
            </div>
          </div>
        </SectionShell>
      ) : null}

      {activeSection === 'seguimiento' ? (
        <SectionShell
          title="Seguimiento · Décimos y pagos"
          subtitle="Asigna décimos, registra los cobros y confirma la revisión antes del cierre. Guarda los cambios de campaña desde la cabecera."
          actions={
            <>
              <ActionButton icon={UserRoundPlus} iconOnly={false} onClick={() => setActiveSection('octubre')} size="sm" variant="secondary">Gestionar participantes</ActionButton>
            </>
          }
        >
          <div className="space-y-4">
            <div className="grid gap-2 lg:grid-cols-6">
              <SummaryPill label={`Disponible ${draft.numero1 || 'Nº 1'}`} value={String(availableNumero1)} tone={stockTone(availableNumero1)} />
              <SummaryPill label={`Disponible ${draft.numero2 || 'Nº 2'}`} value={String(availableNumero2)} tone={stockTone(availableNumero2)} />
              <SummaryPill label="Disponible total" value={String(availableTotal)} tone={stockTone(availableTotal)} />
              <SummaryPill label="Total cobrado" value={money(paid)} />
              <SummaryPill label="Pendiente de cobro" value={money(pendingAmount)} tone={pendingAmount > 0 ? 'alert' : 'good'} />
              <SummaryPill label="Caja" value={money(cash)} />
              <SummaryPill label="Bizum" value={money(bizum)} />
              <SummaryPill label="Transferencias" value={money(transferencias)} />
            </div>

            <div className="flex flex-wrap items-center gap-2"><ActionButton icon={CircleDollarSign} iconOnly={false} onClick={() => setActiveSection('arqueos')} size="sm" variant="secondary">Arqueos de caja fuerte</ActionButton></div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-56 flex-1 max-w-md"><Search className="absolute left-2.5 top-2 text-metro-muted" size={14} /><input className={`${inputClass} pl-8`} placeholder="Buscar persona o nº empleado" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
              <select className={`${inputClass} w-auto min-w-32`} value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value as typeof paymentFilter)}><option value="todos">Todos</option><option value="pagados">Pagados</option><option value="pendientes">Pendientes</option></select>
              <label className="ml-auto inline-flex items-center gap-2 rounded-xl border border-metro-border bg-metro-surface px-3 py-2.5 text-xs text-metro-secondary"><input checked={draft.workflow.seguimientoIniciado} onChange={(e) => setWorkflowFlag('seguimientoIniciado', e.target.checked)} type="checkbox" />Seguimiento iniciado</label>
              <label className="inline-flex items-center gap-2 rounded-xl border border-metro-border bg-metro-surface px-3 py-2.5 text-xs text-metro-secondary"><input checked={seguimientoDone} disabled={campaignBusy || remoteConflict} onChange={(e) => void setSeguimientoReviewed(e.target.checked)} type="checkbox" />Seguimiento revisado</label>
            </div>

            <LoteriaTrackingTable
              campaign={draft}
              requests={filteredRequests}
              savedPayments={savedPayments}
              onUpdate={updateRequest}
              onTogglePaid={togglePaid}
            />
          </div>
        </SectionShell>
      ) : null}

      {activeSection === 'arqueos' ? (
        <SectionShell title="Arqueos · Caja fuerte" subtitle="Cierres diarios de efectivo, salidas y entradas justificadas e histórico de diferencias.">
          <LoteriaArqueos campaign={campaign} onSave={saveCashRecords} blocked={dirty || remoteConflict || campaignBusy} />
        </SectionShell>
      ) : null}

      {activeSection === null && <LoteriaHistoricalPanel activeYear={draft.year} />}

      {campaignDialogNode}
      {workflowSaving && <InlineNotice tone="info">Guardando el avance del flujograma…</InlineNotice>}
      {remoteConflict && (
        <InlineNotice tone="warning" action={<ActionButton variant="secondary" onClick={() => { setDraft(campaign); clearRecoveryDraft(); setRemoteConflict(false); }}>Descartar borrador y cargar cambios compartidos</ActionButton>}>
          <span>La campaña compartida ha cambiado mientras editabas. Tu borrador sigue intacto, pero no se permite guardarlo sobre la nueva versión. Copia los cambios que necesites antes de descartarlo.</span>
        </InlineNotice>
      )}
      {excelPending && <InlineNotice tone="warning">Excel automático pendiente de actualizar. Los datos ya están guardados en SQLite. Reintenta desde la cabecera cuando no tengas cambios sin guardar.</InlineNotice>}
      <FloatingSaveAction
        buttonLabel="Guardar campaña"
        onSave={persist}
        saving={draftSaving}
        visible={(dirty || draftSaving) && !remoteConflict && (!campaignBusy || draftSaving)}
      />

      {activeSection === 'cierre' ? (
        <SectionShell
          title="Cierre · Cuadre final"
          subtitle="Revisa sobrantes, pendientes de pago, caja y exporta el resultado de la campaña."
        >
          <div className="space-y-4">
            {!seguimientoDone && <InlineNotice tone="warning" action={<ActionButton variant="secondary" onClick={() => setActiveSection('seguimiento')}>Revisar seguimiento</ActionButton>}>Para cerrar la campaña debes marcar primero el seguimiento como revisado.</InlineNotice>}
            {pendingAmount > 0 && <InlineNotice tone="warning" action={<ActionButton variant="secondary" onClick={() => { setPaymentFilter('pendientes'); setSearch(''); setActiveSection('seguimiento'); }}>Ver cobros pendientes</ActionButton>}>Quedan {money(pendingAmount)} pendientes de cobro.</InlineNotice>}
            {(availableNumero1 < 0 || availableNumero2 < 0) && <InlineNotice tone="warning" action={<ActionButton variant="secondary" onClick={() => setActiveSection('octubre')}>Revisar décimos asignados</ActionButton>}>Hay más décimos solicitados que encargados en alguno de los números.</InlineNotice>}
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
              <MetricCard icon={Euro} label="Total cobrado" value={money(paid)} detail={`${draft.requests.filter((request) => request.pagado).length} pagos registrados`} />
              <MetricCard icon={CircleDollarSign} label="Dinero en caja" value={money(cash)} detail="Cobros en efectivo" />
              <MetricCard icon={Euro} label="Cobros por Bizum" value={money(bizum)} detail="No suma a caja física" />
              <MetricCard icon={Euro} label="Transferencias" value={money(transferencias)} detail="No suma a caja física" />
              <MetricCard icon={Ticket} label="Pendiente de cobro" value={money(pendingAmount)} detail={`${draft.requests.filter((request) => !request.pagado).length} personas pendientes`} />
            </div>
            <div className="grid gap-3 xl:grid-cols-[0.85fr_1.15fr]">
              <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
                <div className="mb-3 flex items-center justify-between gap-2"><h4 className="text-xs font-extrabold text-metro-text">Resumen por número</h4><label className="inline-flex items-center gap-2 text-xs text-metro-muted"><input checked={draft.workflow.campanaCerrada} onChange={(e) => void setCampaignClosed(e.target.checked)} disabled={campaignBusy || remoteConflict} type="checkbox" />Campaña cerrada</label></div>
                <div className="space-y-2">
                  <div className="rounded-xl border border-metro-border bg-metro-panel p-3"><p className="text-xs font-extrabold text-metro-text">{draft.numero1 || 'Número 1'}</p><div className="mt-2 grid gap-2 sm:grid-cols-3"><SummaryPill label="Encargados" value={String(draft.decimosNumero1)} /><SummaryPill label="Solicitados" value={String(requestedNumero1)} /><SummaryPill label="Disponibles" value={String(availableNumero1)} tone={stockTone(availableNumero1)} /></div></div>
                  <div className="rounded-xl border border-metro-border bg-metro-panel p-3"><p className="text-xs font-extrabold text-metro-text">{draft.numero2 || 'Número 2'}</p><div className="mt-2 grid gap-2 sm:grid-cols-3"><SummaryPill label="Encargados" value={String(draft.decimosNumero2)} /><SummaryPill label="Solicitados" value={String(requestedNumero2)} /><SummaryPill label="Disponibles" value={String(availableNumero2)} tone={stockTone(availableNumero2)} /></div></div>
                </div>
              </div>
              <div className="rounded-xl border border-metro-border bg-metro-surface/70 p-3.5">
                <h4 className="mb-3 text-xs font-extrabold text-metro-text">Estado final</h4>
                <div className="grid gap-2 md:grid-cols-2"><SummaryPill label="Participantes" value={String(draft.requests.length)} /><SummaryPill label="Pendientes de pago" value={String(draft.requests.filter((request) => !request.pagado).length)} tone={pendingAmount > 0 ? 'alert' : 'good'} /><SummaryPill label="Importe pendiente" value={money(pendingAmount)} tone={pendingAmount > 0 ? 'alert' : 'good'} /><SummaryPill label="Disponible total" value={String(availableTotal)} tone={stockTone(availableTotal)} /></div>
              </div>
            </div>
          </div>
        </SectionShell>
      ) : null}
    </div>
  );
}
