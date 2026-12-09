import { CalendarDays, RotateCcw, Save } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { addMonths as addTicketYearMonth } from '../domain/ticketDates';
import { useTicketRestauranteWriteActions } from '../store/useTicketRestauranteWriteActions';
import {
  buildTicketDebtRegularization,
  buildTicketManualDebt,
  buildYearCalendar,
  calculateMonthlyTicketOrder,
  calculateTicketAbsenceMonthImpact,
  calculateTicketAbsenceTicketImpact,
  calculateTicketContribution,
  EMPTY_TICKET_CALENDAR_DRAFT,
  EMPTY_TICKET_PERSON_DRAFT,
  filterTicketRestaurantAbsencesByMonth,
  getEffectiveTicketPrice,
  getTicketMonthlyWorkflowReview,
  visibleTicketCalendars,
  type TicketCalendar,
  type TicketDebtRegularizationDraft,
  type TicketManualDebtDraft,
  type TicketCalendarDraft,
  type TicketPerson,
  type TicketPersonDraft,
  type TicketRestaurantAbsence,
  normalizeTicketEmployeeNumber,
  ticketPeopleExistingInMonth,
} from '../domain/ticketRestaurante';
import {
  importTicketRestaurantAbsencesFromFile,
  saveTicketRestaurantAbsencePreviewRows,
  validateTicketRestaurantAbsencePreviewRows,
  type TicketRestaurantAbsencePreviewRow,
} from '../domain/importAbsences';
import {
  importTicketManutencionesFromFile,
  validateTicketManutencionPreviewRows,
  type TicketManutencionDraft,
  type TicketManutencionPreviewRow,
} from '../domain/importManutenciones';
import { importTicketPeopleFromFile, type TicketPeopleImportResult } from '../domain/importPeople';
import { useTicketRestauranteStore } from '../store/useTicketRestauranteStore';
import { PageHeader } from '../../../components/ui/PageHeader';
import { FloatingSaveAction } from '../../../components/ui/FloatingSaveAction';
import { useAppDialog } from '../../../hooks/useAppDialog';
import { useToast } from '../../../components/ui/useToast';
import { useEmployeeStore } from '../../plantilla/store/useEmployeeStore';
import { setEditorDirty, unregisterDirtyEditor } from '../../../services/dirtyEditors';
import { buildFilterLabel } from '../../../shared/export/filterLabel';
import {
  CalendarToolbar,
  EmptyCalendar,
  Legend,
  MonthCalendar,
} from './TicketRestauranteCalendarPanels';
import { PeoplePanel } from './TicketRestaurantePeoplePanel';
import { TicketPriceModal, TicketRulesModal } from './TicketRestauranteConfigModals';
import { CalculationPanel } from './TicketRestauranteCalculationPanel';
import { useTicketPeriod } from './useTicketPeriod';
import { TicketRestauranteWorkflow } from './TicketRestauranteWorkflow';
import { TicketMonthlyInputReview, type TicketReviewKind } from './TicketMonthlyInputReview';
import { TicketRestauranteSubviewNav, type TicketRestauranteSubview } from './TicketRestauranteSubviewNav';
import { TicketRestaurantePeopleImportModal } from './TicketRestaurantePeopleImportModal';
import { TicketRestauranteManualDebtPanel } from './TicketRestauranteManualDebtPanel';
import { TicketRestauranteManualPeoplePanel } from './TicketRestauranteManualPeoplePanel';
import { TicketRestauranteAnnualBalance } from './TicketRestauranteAnnualBalance';
import { TicketRestauranteAbsenceTypesPanel } from './TicketRestauranteAbsenceTypesPanel';
import { getUnconfiguredAbsenceMotives, applyAbsenceTypeRules, preserveExistingAbsenceDecisions, normalizeAbsenceMotive } from '../domain/absenceTypeRules';
import type { TicketAbsenceTypeRule } from '../domain/ticketRestauranteTypes';
import { ActionButton } from '../../../components/ui/ActionButton';
import {
  TicketRestauranteAbsenceImportHelpModal,
  TicketRestauranteManutencionMonthModal,
} from './TicketRestauranteOperationalModals';
import { TICKET_RESTAURANTE_HELP_SECTIONS, MONTH_OPTIONS } from './ticketRestaurantePageConfig';
import {
  formatManutencionMonth,
  formatSaveSummary,
  normalizeTicketEmployeeSearch,
  sortByName,
  sortContributionCalculationRows,
  sortMonthlyCalculationRows,
  toAbsencePreviewRow,
  toCalendarDraft,
  toManutencionDetailAbsences,
  toPersonDraft,
  withTicketWorkflowReview,
} from './ticketRestaurantePageHelpers';
import { selectVisibleTicketPeople, selectTicketManutencionesByMonth } from './ticketRestauranteViewSelectors';
import {
  ABSENCE_MODEL_HEADERS,
  MANUTENCIONES_MODEL_HEADERS,
  PEOPLE_EXPORT_HEADERS,
  absenceExportColumns,
  contributionCalculationExportColumns,
  exportCsv,
  monthlyCalculationExportColumns,
  ticketPersonExportColumns,
} from './ticketRestauranteExport';
import { ManutencionesPanel } from './TicketRestauranteManutencionesPanel';
import { useConfiguracionStore } from '../../configuracion/store/useConfiguracionStore';
import { syncTicketRestauranteMonthlyBackup } from '../services/ticketRestauranteMonthlyBackup';
import {
  AbsencePreviewModal,
  AbsencesTable,
  type TicketAbsenceDisplayRow,
} from './TicketRestauranteAbsencesTable';

export function TicketRestaurantePage({
  initialAbsenceId = null,
  navigationNonce,
}: {
  initialAbsenceId?: string | null;
  navigationNonce?: number;
}) {
  const calendars = useTicketRestauranteStore((state) => state.calendars);
  const absences = useTicketRestauranteStore((state) => state.absences);
  const people = useTicketRestauranteStore((state) => state.people);
  const config = useTicketRestauranteStore((state) => state.config);
  const rutaBackupTickets = useConfiguracionStore((state) => state.rutaExportacionTicketRestaurante);
  const manutenciones = useTicketRestauranteStore((state) => state.manutenciones);
  const loadTickets = useTicketRestauranteStore((state) => state.load);
  const {
    createCalendar,
    updateCalendar,
    toggleCalendarActive,
    removeCalendar,
    saveAbsences,
    removeAbsence,
    upsertPerson,
    removePerson,
    updateConfig,
    saveManutenciones,
    removeManutencion,
    importPeople,
  } = useTicketRestauranteWriteActions();
  const employees = useEmployeeStore((state) => state.employees);
  const loadEmployees = useEmployeeStore((state) => state.load);
  const [selectedCalendarId, setSelectedCalendarId] = useState('');
  const { alert, confirm, dialogNode } = useAppDialog();
  const toast = useToast();
  const [activeSubview, setActiveSubview] = useState<TicketRestauranteSubview | null>(null);
  const [referencePeriod] = useState(() => {
    const today = new Date();
    return { year: today.getFullYear(), month: today.getMonth() + 1 };
  });
  const initialOrderPeriod = addTicketYearMonth(referencePeriod.year, referencePeriod.month, 1);
  const initialContributionPeriod = addTicketYearMonth(referencePeriod.year, referencePeriod.month, -1);
  const [year, setYear] = useState(referencePeriod.year);
  const order = useTicketPeriod(initialOrderPeriod);
  const absenceList = useTicketPeriod(referencePeriod);
  const manutencionList = useTicketPeriod(initialOrderPeriod);
  const contribution = useTicketPeriod(initialContributionPeriod);
  const manutencionImputation = useTicketPeriod(initialOrderPeriod);
  const { year: calculationYear, month: calculationMonth } = order.period;
  const { period: { year: absenceYear, month: absenceMonth }, setPeriod: setAbsencePeriod } = absenceList;
  const { year: manutencionYear, month: manutencionMonth } = manutencionList.period;
  const { year: contributionYear, month: contributionMonth } = contribution.period;
  const { year: manutencionImputationYear, month: manutencionImputationMonth } = manutencionImputation.period;
  const [calendarDraft, setCalendarDraft] = useState<TicketCalendarDraft>(
    EMPTY_TICKET_CALENDAR_DRAFT,
  );
  const [calendarFormBaseline, setCalendarFormBaseline] = useState(EMPTY_TICKET_CALENDAR_DRAFT);
  const calendarEditorId = useId();
  const [personDraft, setPersonDraft] = useState<TicketPersonDraft>(EMPTY_TICKET_PERSON_DRAFT);
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [editingCalendarId, setEditingCalendarId] = useState<string | null>(null);
  const [calendarDayDraft, setCalendarDayDraft] = useState<string[]>([]);
  const [calendarDaysDirty, setCalendarDaysDirty] = useState(false);
  const [isSavingCalendarDays, setIsSavingCalendarDays] = useState(false);
  const calendarDayDraftIdRef = useRef<string | null>(null);
  const [previewRows, setPreviewRows] = useState<TicketRestaurantAbsencePreviewRow[]>([]);
  const [importMessage, setImportMessage] = useState('');
  const [pendingAbsenceMotives, setPendingAbsenceMotives] = useState<string[]>([]);
  const pendingAbsenceFile = useRef<File | null>(null);
  const absenceImportEditorId = useId();
  const [peopleImportMessage, setPeopleImportMessage] = useState('');
  const [peopleImportPreview, setPeopleImportPreview] = useState<TicketPeopleImportResult | null>(null);
  const [peopleImportFileName, setPeopleImportFileName] = useState('');
  const [isPeopleImportSaving, setIsPeopleImportSaving] = useState(false);
  const [absenceImportFileName, setAbsenceImportFileName] = useState('');
  const [manutencionImportFileName, setManutencionImportFileName] = useState('');
  const [manutencionImportMessage, setManutencionImportMessage] = useState('');
  const [manutencionPreviewRows, setManutencionPreviewRows] = useState<
    TicketManutencionPreviewRow[]
  >([]);
  const [manualManutencionEmployee, setManualManutencionEmployee] = useState('');
  const [manualManutencionDate, setManualManutencionDate] = useState('');
  const [isManutencionMonthModalOpen, setIsManutencionMonthModalOpen] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isAbsenceSaving, setIsAbsenceSaving] = useState(false);
  const [isImportingAbsences, setIsImportingAbsences] = useState(false);
  const [isImportingManutenciones, setIsImportingManutenciones] = useState(false);
  const [isWorkflowReviewSaving, setIsWorkflowReviewSaving] = useState(false);
  const [isAbsenceImportHelpOpen, setIsAbsenceImportHelpOpen] = useState(false);
  const [editingAbsenceId, setEditingAbsenceId] = useState<string | null>(null);
  const [isPriceModalOpen, setIsPriceModalOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const peopleFileInputRef = useRef<HTMLInputElement | null>(null);
  const manutencionesFileInputRef = useRef<HTMLInputElement | null>(null);
  const processedNavigationNonceRef = useRef<number | undefined>(undefined);

  const isCalendarFormDirty = JSON.stringify(calendarDraft) !== JSON.stringify(calendarFormBaseline);

  useEffect(() => {
    setEditorDirty(calendarEditorId, calendarDaysDirty || isCalendarFormDirty, {
      recoverableOnNavigation: false,
    });
    return () => unregisterDirtyEditor(calendarEditorId);
  }, [calendarDaysDirty, calendarEditorId, isCalendarFormDirty]);

  useEffect(() => {
    loadTickets();
    loadEmployees();
  }, [loadEmployees, loadTickets]);

  const visibleCalendars = useMemo(
    () => sortByName(visibleTicketCalendars(calendars)),
    [calendars],
  );
  const selectedCalendar = useMemo(
    () => visibleCalendars.find((calendar) => calendar.id === selectedCalendarId) ?? null,
    [selectedCalendarId, visibleCalendars],
  );
  const yearCalendar = useMemo(
    () =>
      selectedCalendar
        ? buildYearCalendar({ ...selectedCalendar, diasSinTicket: calendarDayDraft }, year)
        : [],
    [calendarDayDraft, selectedCalendar, year],
  );
  const visiblePeople = useMemo(
    () =>
      selectVisibleTicketPeople(people),
    [people],
  );
  const visibleManutenciones = useMemo(
    () =>
      selectTicketManutencionesByMonth(manutenciones, manutencionYear, manutencionMonth),
    [manutencionMonth, manutencionYear, manutenciones],
  );

  const activeTicketEmployeeNumbers = useMemo(
    () =>
      new Set(
        people
          .filter((person) => person.activo && !person.deletedAt)
          .map((person) => normalizeTicketEmployeeNumber(person.empleado)),
      ),
    [people],
  );

  const applyCalendarTicketImpactToPreviewRows = useCallback(
    (rows: readonly TicketRestaurantAbsencePreviewRow[]): TicketRestaurantAbsencePreviewRow[] =>
      rows.map((row) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(row.desde) || !/^\d{4}-\d{2}-\d{2}$/.test(row.hasta)) {
          return row;
        }

        const person = people.find(
          (item) =>
            !item.deletedAt &&
            item.activo &&
            normalizeTicketEmployeeNumber(item.empleado) ===
              normalizeTicketEmployeeNumber(row.empleado),
        );
        const calendar = person
          ? calendars.find(
              (item) => !item.deletedAt && item.activo && item.id === person.calendarId,
            )
          : undefined;

        if (!person || !calendar) {
          return row;
        }

        const impact = calculateTicketAbsenceTicketImpact(
          {
            empleado: person.empleado,
            desde: row.desde,
            hasta: row.hasta,
            motivo: row.motivo,
          },
          people,
          calendars,
          config,
        );

        return {
          ...row,
          // El calendario puede impedir que una ausencia descuente tickets,
          // pero nunca debe volver a activar una ausencia que el usuario o
          // el fichero haya marcado expresamente como "no afecta".
          afectaTicket: row.afectaTicket && impact.afectaTicket,
        };
      }),
    [calendars, config, people],
  );
  const calculationAbsences = useMemo(
    () => [...absences, ...toManutencionDetailAbsences(manutenciones)],
    [absences, manutenciones],
  );

  // El cálculo mensual se memoiza por sus datos de entrada para evitar que el
  // efecto del backup se ejecute continuamente al renderizar sin cambios.
  const calculationPeople = useMemo(
    () => ticketPeopleExistingInMonth(people, calculationYear, calculationMonth),
    [people, calculationYear, calculationMonth],
  );
  const monthCalculation = useMemo(
    () => calculateMonthlyTicketOrder(
      calculationPeople,
      calendars,
      absences,
      config,
      calculationYear,
      calculationMonth,
      manutenciones,
    ),
    [calculationPeople, calendars, absences, config, calculationYear, calculationMonth, manutenciones],
  );
  // El Excel espejo usa el mismo preset que el botón Exportar. No modifica el pedido.
  // Se espera a que terminen las ediciones encadenadas antes de escribir en red.
  useEffect(() => {
    if (!rutaBackupTickets.trim() || !people.length || !calendars.length) return;
    const timer = window.setTimeout(() => {
      void syncTicketRestauranteMonthlyBackup({
        config,
        year: calculationYear,
        month: calculationMonth,
        rows: sortMonthlyCalculationRows(monthCalculation.rows),
        absences: calculationAbsences,
      }).then((errorMessage) => {
        if (errorMessage) console.warn(errorMessage);
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [rutaBackupTickets, people, calendars, config, calculationYear, calculationMonth, calculationAbsences, monthCalculation.rows]);

  const contributionPeople = ticketPeopleExistingInMonth(people, contributionYear, contributionMonth);
  const contributionCalculation = calculateTicketContribution(
    contributionPeople,
    calendars,
    absences,
    config,
    contributionYear,
    contributionMonth,
    manutenciones,
  );

  const visibleAbsences = useMemo<TicketAbsenceDisplayRow[]>(
    () =>
      filterTicketRestaurantAbsencesByMonth(absences, absenceYear, absenceMonth)
        .map((absence) => ({
          ...absence,
          ...calculateTicketAbsenceMonthImpact(
            absence,
            people,
            visibleCalendars,
            config,
            absenceYear,
            absenceMonth,
          ),
        })),
    [absenceMonth, absenceYear, absences, config, people, visibleCalendars],
  );


  const workflowAbsencePeriod = useMemo(
    () => addTicketYearMonth(calculationYear, calculationMonth, -1),
    [calculationMonth, calculationYear],
  );
  const workflowAbsenceCount = useMemo(
    () => filterTicketRestaurantAbsencesByMonth(
      absences, workflowAbsencePeriod.year, workflowAbsencePeriod.month,
    ).length,
    [absences, workflowAbsencePeriod],
  );
  const workflowManutencionCount = useMemo(
    () =>
      manutenciones.filter(
        (row) =>
          !row.deletedAt &&
          row.imputacionYear === calculationYear &&
          row.imputacionMonth === calculationMonth,
      ).length,
    [calculationMonth, calculationYear, manutenciones],
  );
  const workflowActivePeople = useMemo(
    () => calculationPeople.filter((person) => person.activo).length,
    [calculationPeople],
  );
  const workflowReview = useMemo(
    () => getTicketMonthlyWorkflowReview(config, calculationYear, calculationMonth),
    [calculationMonth, calculationYear, config],
  );

  const absencesReviewBlocked = isImportingAbsences || isPreviewOpen || isAbsenceSaving || pendingAbsenceMotives.length > 0;
  useEffect(() => {
    setEditorDirty(absenceImportEditorId, absencesReviewBlocked, { recoverableOnNavigation: false });
    return () => unregisterDirtyEditor(absenceImportEditorId);
  }, [absenceImportEditorId, absencesReviewBlocked]);
  const manutencionesReviewBlocked = isImportingManutenciones || manutencionPreviewRows.length > 0;
  const handleWorkflowReviewChange = useCallback(
    async (kind: TicketReviewKind, checked: boolean) => {
      if (isWorkflowReviewSaving || (checked && (
        (kind === 'absencesReviewed' && absencesReviewBlocked) ||
        (kind === 'manutencionesReviewed' && manutencionesReviewBlocked)
      ))) return;
      setIsWorkflowReviewSaving(true);
      try {
        const result = await updateConfig(
          withTicketWorkflowReview(config, calculationYear, calculationMonth, kind, checked),
        );
        if (!result.ok) {
          await alert(result.message ?? 'No se ha podido guardar la revisión mensual.');
        }
      } finally {
        setIsWorkflowReviewSaving(false);
      }
    },
    [alert, calculationMonth, calculationYear, config, updateConfig, isWorkflowReviewSaving, absencesReviewBlocked, manutencionesReviewBlocked],
  );

  useEffect(() => {
    if (
      selectedCalendarId &&
      visibleCalendars.some((calendar) => calendar.id === selectedCalendarId)
    ) {
      return;
    }

    setSelectedCalendarId(visibleCalendars[0]?.id ?? '');
  }, [selectedCalendarId, visibleCalendars]);

  useEffect(() => {
    if (!selectedCalendar) {
      calendarDayDraftIdRef.current = null;
      setCalendarDayDraft([]);
      setCalendarDaysDirty(false);
      return;
    }

    const changedCalendar = calendarDayDraftIdRef.current !== selectedCalendar.id;
    if (changedCalendar || !calendarDaysDirty) {
      calendarDayDraftIdRef.current = selectedCalendar.id;
      setCalendarDayDraft([...selectedCalendar.diasSinTicket]);
      setCalendarDaysDirty(false);
    }
  }, [calendarDaysDirty, selectedCalendar]);

  const resetForm = () => {
    setCalendarDraft(EMPTY_TICKET_CALENDAR_DRAFT);
    setCalendarFormBaseline(EMPTY_TICKET_CALENDAR_DRAFT);
    setEditingCalendarId(null);
  };

  const cancelCalendarEdit = async () => {
    if (isCalendarFormDirty && !(await confirm(
      'Se perderán los cambios del formulario de calendario. ¿Descartar cambios?',
      { title: 'Descartar cambios del calendario', confirmLabel: 'Descartar', cancelLabel: 'Seguir editando', danger: true },
    ))) return;
    resetForm();
  };

  const saveCalendar = async () => {
    if (!calendarDraft.nombre.trim()) {
      return;
    }

    if (editingCalendarId) {
      const result = await updateCalendar(editingCalendarId, (current) => ({
        ...calendarDraft,
        diasSinTicket: current.diasSinTicket,
      }));
      if (!result.ok) {
        await alert(result.message ?? 'No se ha podido guardar el calendario.');
        return;
      }
      setSelectedCalendarId(editingCalendarId);
    } else {
      const result = await createCalendar(calendarDraft);
      if (!result.ok) {
        await alert(result.message);
        return;
      }
      setSelectedCalendarId(result.id);
    }
    resetForm();
  };

  const editCalendar = async (calendar: TicketCalendar) => {
    if (editingCalendarId === calendar.id) return;
    if (isCalendarFormDirty) {
      const confirmed = await confirm(
        'Hay datos de calendario sin guardar. Si abre otro formulario, se perderán. ¿Desea continuar?',
        { title: 'Cambios sin guardar', confirmLabel: 'Cambiar sin guardar', cancelLabel: 'Seguir editando', danger: true },
      );
      if (!confirmed) return;
    }
    const draft = toCalendarDraft(calendar);
    setCalendarDraft(draft);
    setCalendarFormBaseline(draft);
    setEditingCalendarId(calendar.id);
    setSelectedCalendarId(calendar.id);
  };

  const handleToggleCalendarActive = (calendarId: string) => {
    void (async () => {
      const result = await toggleCalendarActive(calendarId);
      if (!result.ok) {
        await alert(result.message ?? 'No se ha podido actualizar el calendario.');
      }
    })();
  };

  const resetPersonForm = () => {
    setPersonDraft(EMPTY_TICKET_PERSON_DRAFT);
    setEditingPersonId(null);
  };

  const savePerson = async () => {
    if (!personDraft.empleado.trim() || !personDraft.nombre.trim() || !personDraft.calendarId) {
      return false;
    }

    const result = await upsertPerson(personDraft);
    if (!result.ok) {
      await alert(result.message ?? 'No se ha podido guardar la persona.');
      return false;
    }
    resetPersonForm();
    return true;
  };

  const editPerson = (person: TicketPerson) => {
    setPersonDraft(toPersonDraft(person));
    setEditingPersonId(person.empleado);
  };

  const handleRemovePerson = (empleado: string) => {
    void (async () => {
      const result = await removePerson(empleado);
      if (!result.ok) {
        await alert(result.message ?? 'No se ha podido eliminar la persona.');
      }
    })();
  };

  const removeCalendarAndPeople = async (calendarId: string) => {
    const associatedPeople = visiblePeople.filter((person) => person.calendarId === calendarId);
    const calendarName =
      calendars.find((calendar) => calendar.id === calendarId)?.nombre ?? 'este calendario';

    if (associatedPeople.length > 0) {
      const confirmed = await confirm(
        `El calendario "${calendarName}" tiene ${associatedPeople.length} persona(s) adscrita(s). ` +
          'Si continúas, se eliminarán también esas personas de Ticket Restaurante. ¿Continuar?',
        { confirmLabel: 'Eliminar', danger: true, title: 'Eliminar calendario' },
      );

      if (!confirmed) {
        return;
      }
    } else if (
      !(await confirm(`¿Eliminar el calendario "${calendarName}"?`, {
        confirmLabel: 'Eliminar',
        danger: true,
        title: 'Eliminar calendario',
      }))
    ) {
      return;
    }

    const result = await removeCalendar(calendarId);
    if (!result.ok) {
      await alert(result.message ?? 'No se ha podido eliminar el calendario.');
    }
  };

  const handleYearChange = (value: string) => {
    const parsedYear = Number(value);
    if (Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2200) {
      setYear(parsedYear);
    }
  };

  const handleToggleDay = (fecha: string) => {
    if (!selectedCalendar) return;
    const next = new Set(calendarDayDraft);
    if (next.has(fecha)) next.delete(fecha);
    else next.add(fecha);

    const savedDays = selectedCalendar.diasSinTicket;
    setCalendarDayDraft(Array.from(next).sort());
    setCalendarDaysDirty(savedDays.length !== next.size || savedDays.some((day) => !next.has(day)));
  };

  const saveCalendarDays = async () => {
    if (!selectedCalendar || !calendarDaysDirty || isSavingCalendarDays) return;

    setIsSavingCalendarDays(true);
    const result = await updateCalendar(selectedCalendar.id, (current) => ({
      ...toCalendarDraft(current),
      diasSinTicket: calendarDayDraft,
    }));
    setIsSavingCalendarDays(false);

    if (!result.ok) {
      await alert(
        result.message ??
          'No se han podido guardar los cambios del calendario. Recarga antes de continuar.',
      );
      return;
    }

    setCalendarDaysDirty(false);
  };

  const discardCalendarDays = async () => {
    if (!selectedCalendar || !calendarDaysDirty) return;
    const confirmed = await confirm(
      'Se perderán las fechas modificadas desde el último guardado. ¿Descartar cambios?',
      { confirmLabel: 'Descartar', danger: true, title: 'Descartar cambios del calendario' },
    );
    if (!confirmed) return;

    setCalendarDayDraft([...selectedCalendar.diasSinTicket]);
    setCalendarDaysDirty(false);
  };

  const handleSelectedCalendarChange = (calendarId: string) => {
    if (!calendarDaysDirty || calendarId === selectedCalendarId) {
      setSelectedCalendarId(calendarId);
      return;
    }

    void (async () => {
      const confirmed = await confirm(
        'Hay fechas del calendario sin guardar. Si cambias de calendario se perderán esos cambios. ¿Continuar?',
        { confirmLabel: 'Cambiar sin guardar', danger: true, title: 'Cambios sin guardar' },
      );
      if (confirmed) setSelectedCalendarId(calendarId);
    })();
  };

  const selectWorkflowOrderPeriod = (year: number, month: number) => {
    order.setPeriod({ year, month });
    absenceList.setPeriod(addTicketYearMonth(year, month, -1));
    if (!manutencionesReviewBlocked) manutencionList.setPeriod({ year, month });
  };

  const openWorkflowAbsences = () => {
    absenceList.setPeriod(workflowAbsencePeriod);
    setActiveSubview('ausencias');
  };

  const openWorkflowManutenciones = () => {
    // Conservar el periodo del borrador hasta que se guarde o se descarte.
    if (!manutencionesReviewBlocked) manutencionList.setPeriod(order.period);
    setActiveSubview('manutenciones');
  };

  const navigateToSubview = (subview: TicketRestauranteSubview | null) => {
    if (subview === activeSubview) return;
    if (subview === 'ausencias') {
      openWorkflowAbsences();
    } else if (subview === 'manutenciones') {
      openWorkflowManutenciones();
    } else {
      setActiveSubview(subview);
    }
  };

  const discardManutencionPreview = async () => {
    if (isImportingManutenciones || isManutencionMonthModalOpen || manutencionPreviewRows.length === 0) return;
    const confirmed = await confirm(
      'Se descartarán las filas pendientes de guardar. Las manutenciones ya guardadas no se modificarán.',
      { title: 'Descartar importación', confirmLabel: 'Descartar borrador', danger: true },
    );
    if (!confirmed) return;
    setManutencionPreviewRows([]);
    setManutencionImportFileName('');
    setManutencionImportMessage('Borrador descartado. No se han modificado los registros guardados.');
  };

  const handleImportFile = async (file: File | null, rules = useTicketRestauranteStore.getState().config.absenceTypeRules ?? []) => {
    if (!file || isImportingAbsences) {
      return;
    }

    setIsImportingAbsences(true);
    pendingAbsenceFile.current = null;
    setPendingAbsenceMotives([]);
    setAbsenceImportFileName(file.name);
    setImportMessage(`Procesando ${file.name}...`);

    try {
      const rows = await importTicketRestaurantAbsencesFromFile(file);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      if (rows.length === 0) {
        setPreviewRows([]);
        setEditingAbsenceId(null);
        setIsPreviewOpen(false);
        setImportMessage(
          'No se han detectado ausencias importables. El fichero debe tener formato limpio o ZERKOS.',
        );
        return;
      }

      const activePersonRows = rows.filter((row) =>
        activeTicketEmployeeNumbers.has(normalizeTicketEmployeeNumber(row.empleado)),
      );
      const pending = getUnconfiguredAbsenceMotives(activePersonRows, rules);
      if (pending.length > 0) {
        pendingAbsenceFile.current = file;
        setPendingAbsenceMotives(pending);
        setPreviewRows([]);
        setEditingAbsenceId(null);
        setIsPreviewOpen(false);
        setImportMessage('Configura los nuevos motivos antes de continuar la importación.');
        setActiveSubview('tiposAusencia');
        return;
      }
      const rowsWithTypeRules = applyAbsenceTypeRules(activePersonRows, rules);
      const rowsWithCalendarImpact = applyCalendarTicketImpactToPreviewRows(rowsWithTypeRules);
      // Una reimportación exacta no cambia decisiones individuales ya guardadas.
      const rowsPreservingDecisions = preserveExistingAbsenceDecisions(rowsWithCalendarImpact, useTicketRestauranteStore.getState().absences);
      // Conservamos también las ausencias que no afectan a ticket. Son parte
      // del histórico y, sobre todo, deben poder guardarse como "No" sin
      // desaparecer de la importación.
      const rowsWithTicketRight = rowsPreservingDecisions;
      const ignoredWithoutActiveRight = rows.length - activePersonRows.length;
      const ignoredWithoutTicketDay = rowsWithCalendarImpact.length - rowsWithTicketRight.length;
      const rowsWithErrors = rowsWithTicketRight.filter((row) => row.errors.length > 0).length;

      if (rowsWithTicketRight.length === 0) {
        setPreviewRows([]);
        setEditingAbsenceId(null);
        setIsPreviewOpen(false);
        setImportMessage(
          [
            'No se ha importado ninguna ausencia.',
            ignoredWithoutActiveRight > 0
              ? `${ignoredWithoutActiveRight} fila(s) pertenecen a personas sin derecho activo a Ticket Restaurante.`
              : '',
            ignoredWithoutTicketDay > 0
              ? `${ignoredWithoutTicketDay} fila(s) no coinciden con ningún día que genere ticket según el calendario asignado.`
              : '',
          ]
            .filter(Boolean)
            .join(' '),
        );
        return;
      }

      setEditingAbsenceId(null);
      setPreviewRows(rowsWithTicketRight);
      setImportMessage(
        [
          `Ausencias detectadas: ${rows.length}.`,
          `A revisar: ${rowsWithTicketRight.length}.`,
          ignoredWithoutActiveRight > 0
            ? `Ignoradas por persona sin derecho activo: ${ignoredWithoutActiveRight}.`
            : '',
          ignoredWithoutTicketDay > 0
            ? `Ignoradas sin día con derecho a ticket: ${ignoredWithoutTicketDay}.`
            : '',
          rowsWithErrors > 0 ? `Con errores pendientes de corregir: ${rowsWithErrors}.` : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
      setIsPreviewOpen(true);
    } catch (error) {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setPreviewRows([]);
      setEditingAbsenceId(null);
      setIsPreviewOpen(false);
      setImportMessage(
        error instanceof Error
          ? `No se ha podido importar el fichero: ${error.message}`
          : 'No se ha podido importar el fichero por un error no identificado.',
      );
    } finally {
      setIsImportingAbsences(false);
    }
  };

  const requestAbsenceImport = () => {
    if (pendingAbsenceMotives.length > 0) {
      setActiveSubview('tiposAusencia');
    } else if (!absencesReviewBlocked) {
      setIsAbsenceImportHelpOpen(true);
    }
  };

  const handlePeopleImportFile = async (file: File | null) => {
    if (!file) return;

    setPeopleImportMessage(`Analizando ${file.name}...`);
    setPeopleImportFileName(file.name);
    try {
      const result = await importTicketPeopleFromFile(file, employees, calendars);
      setPeopleImportPreview(result);
      setPeopleImportMessage(
        result.drafts.length > 0
          ? `Análisis completado: ${result.drafts.length} personas preparadas para revisar.`
          : 'No se han detectado personas importables. Revisa Nº empleado y Calendario.',
      );
    } catch (error) {
      setPeopleImportPreview(null);
      setPeopleImportMessage(
        error instanceof Error ? error.message : 'No se ha podido analizar el fichero de personas.',
      );
    } finally {
      if (peopleFileInputRef.current) peopleFileInputRef.current.value = '';
    }
  };

  const confirmPeopleImport = async () => {
    if (!peopleImportPreview || peopleImportPreview.drafts.length === 0) return;
    setIsPeopleImportSaving(true);
    const saveResult = await importPeople(peopleImportPreview.drafts);
    setIsPeopleImportSaving(false);
    if (!saveResult.ok) {
      setPeopleImportMessage(
        saveResult.message ?? 'No se han podido importar las personas. Recarga e inténtalo de nuevo.',
      );
      return;
    }
    setPeopleImportMessage(
      `Importación completada · Procesadas: ${saveResult.imported} · Nuevas: ${saveResult.created} · Actualizadas: ${saveResult.updated} · Sin cambios: ${saveResult.unchanged} · Calendarios creados: ${saveResult.createdCalendars}`,
    );
    setPeopleImportPreview(null);
    setPeopleImportFileName('');
  };

  const updatePreviewRow = (
    rowId: string,
    field: keyof Omit<TicketRestaurantAbsencePreviewRow, 'id' | 'errors'>,
    value: string | boolean,
  ) => {
    setPreviewRows((rows) =>
      rows.map((row) => {
        if (row.id !== rowId) return row;
        const next = { ...row, [field]: value, errors: [] };
        if (field === 'motivo' && typeof value === 'string' && normalizeAbsenceMotive(row.motivo) !== normalizeAbsenceMotive(value)) {
          const rule = (config.absenceTypeRules ?? []).find((item) => normalizeAbsenceMotive(item.motivo) === normalizeAbsenceMotive(value));
          if (rule) return { ...next, afectaTicket: rule.descuentaTicket };
        }
        return next;
      }),
    );
  };

  const addPreviewRow = () => {
    setPreviewRows((rows) => [
      ...rows,
      {
        id: `preview-manual-${Date.now()}`,
        empleado: '',
        nombreApellidos: '',
        desde: '',
        hasta: '',
        motivo: '',
        totalDias: '',
        afectaTicket: true,
        errors: [],
      },
    ]);
  };

  const removePreviewRow = (rowId: string) => {
    setPreviewRows((rows) => rows.filter((row) => row.id !== rowId));
  };

  const savePreviewRows = async () => {
    if (isAbsenceSaving) return;

    const currentAbsences = editingAbsenceId
      ? absences.filter((absence) => absence.id !== editingAbsenceId)
      : absences;
    // No recalculamos aquí `afectaTicket`: hacerlo al guardar pisaba la
    // elección manual del usuario (por ejemplo, desmarcar "Afecta ticket").
    // El impacto de calendario ya se aplicó al cargar/importar la fila.
    const rowsToSave = previewRows;
    const result = saveTicketRestaurantAbsencePreviewRows(currentAbsences, rowsToSave);
    if (result.errors.length > 0) {
      setPreviewRows(validateTicketRestaurantAbsencePreviewRows(rowsToSave));
      setImportMessage(result.errors.join(' '));
      return;
    }

    setIsAbsenceSaving(true);
    try {
      const saveResult = await saveAbsences(result.absences);
      if (!saveResult.ok) {
        const message =
          saveResult.message ??
          'No se han podido guardar las ausencias. Recarga e inténtalo de nuevo.';
        setImportMessage(message);
        toast.error(message);
        return;
      }

      const summary = formatSaveSummary(result);
      setImportMessage(summary);
      setPreviewRows([]);
      setEditingAbsenceId(null);
      setIsPreviewOpen(false);
      toast.success('Ausencias guardadas correctamente.');

      // Detectar posibles altas de bajas largas (ENF/ACC) que venían del mes anterior.
      // La ausencia importada aporta el último día de baja; el alta sugerida es el día siguiente.
      // Se informa, pero nunca se modifica el pedido automáticamente.
      const selectedMonthStart = `${absenceYear}-${String(absenceMonth).padStart(2, '0')}-01`;
      const recoveryCandidates = result.absences
        .filter((absence) => {
          const motive = absence.motivo.trim().toUpperCase();
          if (motive !== 'ENF' && motive !== 'ACC') return false;
          if (absence.desde >= selectedMonthStart) return false;
          const end = new Date(`${absence.hasta}T12:00:00`);
          return (
            end.getFullYear() === absenceYear &&
            end.getMonth() + 1 === absenceMonth
          );
        })
        .filter((absence) =>
          !result.absences.some((other) =>
            other.id !== absence.id &&
            normalizeTicketEmployeeNumber(other.empleado) === normalizeTicketEmployeeNumber(absence.empleado) &&
            ['ENF', 'ACC'].includes(other.motivo.trim().toUpperCase()) &&
            other.desde > absence.hasta,
          ),
        );

      if (recoveryCandidates.length > 0) {
        const next = addTicketYearMonth(absenceYear, absenceMonth, 1);
        const messages = recoveryCandidates.map((absence) => {
          const end = new Date(`${absence.hasta}T12:00:00`);
          end.setDate(end.getDate() + 1);
          const highDate = end.toLocaleDateString('es-ES');

          // La sugerencia de alta debe simular a la persona REINCORPORADA. Si ya estaba
          // excluida del pedido del mes siguiente, calcular con la configuración real
          // devolvería siempre 0 y la sugerencia sería engañosa. Eliminamos únicamente
          // su exclusión del mes sugerido para reutilizar exactamente el motor mensual.
          const normalizedEmployee = normalizeTicketEmployeeNumber(absence.empleado);
          const suggestionConfig = {
            ...config,
            monthlyOrderExclusions: (config.monthlyOrderExclusions ?? []).filter(
              (item) =>
                !(
                  normalizeTicketEmployeeNumber(item.empleado) === normalizedEmployee &&
                  item.year === next.year &&
                  item.month === next.month
                ),
            ),
          };
          const nextCalculation = calculateMonthlyTicketOrder(
            people,
            calendars,
            result.absences,
            suggestionConfig,
            next.year,
            next.month,
            manutenciones,
          );
          const calculation = nextCalculation.rows.find(
            (row) => normalizeTicketEmployeeNumber(row.empleado) === normalizedEmployee,
          );
          if (!calculation) {
            return `${absence.empleado} · ${absence.nombreApellidos}: posible alta desde ${highDate} (${absence.motivo.toUpperCase()}). Sugerencia para ${String(next.month).padStart(2, '0')}/${next.year}: sin cálculo disponible.`;
          }

          const suggestion = `${calculation.ticketsFinales} ticket${calculation.ticketsFinales === 1 ? '' : 's'}`;
          return `${absence.empleado} · ${absence.nombreApellidos}: posible alta desde ${highDate} (${absence.motivo.toUpperCase()}).\nPedido ${String(next.month).padStart(2, '0')}/${next.year} simulando reincorporación: ${suggestion}. Calendario: ${calculation.calendario}; días teóricos: ${calculation.diasTeoricos}; hoja gastos: ${calculation.hojasGastoMes}; deuda aplicada: ${calculation.ausenciasAplicadas}.`;
        });
        void alert(
          `Posibles altas detectadas\n\n${messages.join('\n\n')}\n\nLa fecha se deduce del último día ENF/ACC importado. Revísala antes de usar la sugerencia; el programa no modifica el pedido automáticamente.`,
          { type: 'info' },
        );
      }
    } finally {
      setIsAbsenceSaving(false);
    }
  };

  const editAbsence = useCallback((absence: TicketRestaurantAbsence) => {
    setEditingAbsenceId(absence.id);
    setPreviewRows([toAbsencePreviewRow(absence)]);
    setImportMessage('Edita la ausencia y confirma para guardar los cambios.');
    setIsPreviewOpen(true);
  }, []);

  const handleRemoveAbsence = (absenceId: string) => {
    void (async () => {
      const result = await removeAbsence(absenceId);
      if (!result.ok) {
        await alert(result.message ?? 'No se ha podido eliminar la ausencia.');
      }
    })();
  };

  const handleManutencionesImportFile = async (file: File | null) => {
    if (!file) {
      return;
    }

    setIsImportingManutenciones(true);
    setManutencionImportFileName(file.name);
    setManutencionImportMessage(`Procesando ${file.name}...`);

    try {
      const rows = await importTicketManutencionesFromFile(file, visiblePeople);
      const validatedRows = validateTicketManutencionPreviewRows(rows);
      setManutencionPreviewRows(validatedRows);
      setManutencionImportMessage(
        validatedRows.length > 0
          ? `Leídas ${validatedRows.length} manutenciones. Revisa cuáles descuentan ticket y el motivo antes de guardar.`
          : 'No se han detectado manutenciones de personas con derecho a ticket.',
      );
    } catch (error) {
      setManutencionImportMessage(
        error instanceof Error ? error.message : 'No se pudo importar el fichero de manutenciones.',
      );
    } finally {
      setIsImportingManutenciones(false);
      if (manutencionesFileInputRef.current) {
        manutencionesFileInputRef.current.value = '';
      }
    }
  };

  const addManualManutencionPreviewRow = () => {
    const person = visiblePeople.find(
      (candidate) =>
        normalizeTicketEmployeeSearch(candidate.empleado) ===
        normalizeTicketEmployeeSearch(manualManutencionEmployee),
    );

    if (!person || !manualManutencionDate) {
      return;
    }

    setManutencionPreviewRows((currentRows) =>
      validateTicketManutencionPreviewRows([
        ...currentRows,
        {
          id: `manutencion-manual-${person.empleado}-${manualManutencionDate}-${Date.now()}`,
          empleado: person.empleado,
          nombreApellidos: person.nombreApellidos,
          fechaGasto: manualManutencionDate,
          origen: 'Manual',
          importar: true,
          afectaTicket: true,
          errors: [],
        },
      ]),
    );
    setManualManutencionEmployee('');
    setManualManutencionDate('');
  };

  const saveManutencionPreview = () => {
    const validatedRows = validateTicketManutencionPreviewRows(manutencionPreviewRows);
    setManutencionPreviewRows(validatedRows);

    if (validatedRows.some((row) => row.errors.length > 0)) {
      setManutencionImportMessage('Hay filas con errores. Corrígelas antes de guardar.');
      return;
    }

    if (!validatedRows.some((row) => row.importar)) {
      setManutencionImportMessage('No hay filas marcadas para importar.');
      return;
    }

    manutencionImputation.setPeriod(manutencionList.period);
    setIsManutencionMonthModalOpen(true);
  };

  const invalidateManutencionesReview = (year: number, month: number) =>
    updateConfig((current) => {
      if (!getTicketMonthlyWorkflowReview(current, year, month).manutencionesReviewed) return current;
      return withTicketWorkflowReview(current, year, month, 'manutencionesReviewed', false);
    });

  const confirmSaveManutencionPreview = () => {
    const drafts: TicketManutencionDraft[] = manutencionPreviewRows
      .filter((row) => row.importar && row.errors.length === 0)
      .map((row) => ({
        empleado: row.empleado,
        nombreApellidos: row.nombreApellidos,
        fechaGasto: row.fechaGasto,
        origen: row.origen,
        afectaTicket: row.afectaTicket,
        imputacionYear: manutencionImputationYear,
        imputacionMonth: manutencionImputationMonth,
      }));

    const existingKeys = new Set(
      manutenciones
        .filter((row) => !row.deletedAt)
        .map(
          (row) =>
            `${normalizeTicketEmployeeNumber(row.empleado)}|${row.fechaGasto}|${row.imputacionYear}|${row.imputacionMonth}`,
        ),
    );
    let duplicates = 0;
    let saved = 0;
    drafts.forEach((draft) => {
      const key = `${normalizeTicketEmployeeNumber(draft.empleado)}|${draft.fechaGasto}|${draft.imputacionYear}|${draft.imputacionMonth}`;
      if (existingKeys.has(key)) {
        duplicates += 1;
        return;
      }
      existingKeys.add(key);
      saved += 1;
    });

    void (async () => {
      const result = await saveManutenciones(drafts);
      if (!result.ok) {
        await alert(
          result.message ??
            'No se han podido guardar las manutenciones. Recarga e inténtalo de nuevo.',
          { type: 'error' },
        );
        return;
      }
      const review = saved > 0
        ? await invalidateManutencionesReview(manutencionImputationYear, manutencionImputationMonth)
        : { ok: true };
      setManutencionPreviewRows([]);
      setIsManutencionMonthModalOpen(false);
      manutencionList.setPeriod(manutencionImputation.period);
      const duplicateText = duplicates > 0 ? ` Duplicadas omitidas: ${duplicates}.` : '';
      const reviewText = review.ok ? '' : ' No se pudo actualizar el estado de revisión del pedido.';
      setManutencionImportMessage(
        `Manutenciones guardadas: ${saved}.${duplicateText} Imputación: ${formatManutencionMonth(
          manutencionImputationYear,
          manutencionImputationMonth,
        )}.${reviewText}`,
      );
    })();
  };

  const handleRemoveManutencion = (manutencionId: string) => {
    void (async () => {
      const result = await removeManutencion(manutencionId);
      if (!result.ok) {
        setManutencionImportMessage(result.message ?? 'No se ha podido eliminar la manutención.');
        return;
      }
      const review = await invalidateManutencionesReview(manutencionYear, manutencionMonth);
      if (!review.ok) {
        setManutencionImportMessage('La manutención se eliminó. No se pudo actualizar el estado de revisión del pedido.');
      }
    })();
  };

  useEffect(() => {
    if (!initialAbsenceId || navigationNonce === undefined) {
      return;
    }

    if (processedNavigationNonceRef.current === navigationNonce) {
      return;
    }

    const targetAbsence = absences.find((absence) => absence.id === initialAbsenceId);
    if (!targetAbsence) {
      return;
    }

    const parsedDate = new Date(`${targetAbsence.desde}T00:00:00`);
    if (!Number.isNaN(parsedDate.getTime())) {
      setAbsencePeriod({ year: parsedDate.getFullYear(), month: parsedDate.getMonth() + 1 });
    }

    setActiveSubview('ausencias');
    editAbsence(targetAbsence);
    processedNavigationNonceRef.current = navigationNonce;
  }, [absences, editAbsence, initialAbsenceId, navigationNonce, setAbsencePeriod]);

  const createManualDebt = async (draft: TicketManualDebtDraft) => {
    const now = new Date().toISOString();
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `ticket-manual-debt-${Date.now()}`;
    const debt = buildTicketManualDebt(draft, now, id);
    return updateConfig(
      withTicketWorkflowReview(
        { ...config, manualDebts: [...(config.manualDebts ?? []), debt] },
        calculationYear,
        calculationMonth,
        'manualDebtsReviewed',
        false,
      ),
    );
  };

  const updateManualDebt = async (id: string, draft: TicketManualDebtDraft) => {
    const existing = (config.manualDebts ?? []).find((debt) => debt.id === id);
    if (!existing) {
      return { ok: false, message: 'No se ha encontrado la deuda manual que quieres modificar.' };
    }
    const now = new Date().toISOString();
    const updated = buildTicketManualDebt(draft, now, existing.id);
    return updateConfig(
      withTicketWorkflowReview(
        {
          ...config,
          manualDebts: (config.manualDebts ?? []).map((debt) =>
            debt.id === id
              ? {
                  ...updated,
                  createdAt: existing.createdAt,
                  cancelledAt: existing.cancelledAt,
                  cancellationReason: existing.cancellationReason,
                }
              : debt,
          ),
        },
        calculationYear,
        calculationMonth,
        'manualDebtsReviewed',
        false,
      ),
    );
  };

  const cancelManualDebt = async (id: string, reason: string) => {
    const now = new Date().toISOString();
    return updateConfig(
      withTicketWorkflowReview(
        {
          ...config,
          manualDebts: (config.manualDebts ?? []).map((debt) =>
            debt.id === id
              ? { ...debt, cancelledAt: now, cancellationReason: reason.trim(), updatedAt: now }
              : debt,
          ),
        },
        calculationYear,
        calculationMonth,
        'manualDebtsReviewed',
        false,
      ),
    );
  };

  const saveDebtRegularization = async (draft: TicketDebtRegularizationDraft) => {
    const now = new Date().toISOString();
    const existing = (config.debtRegularizations ?? []).find(
      (item) =>
        normalizeTicketEmployeeNumber(item.empleado) === normalizeTicketEmployeeNumber(draft.empleado) &&
        item.year === draft.year &&
        item.month === draft.month,
    );
    const id = existing?.id ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `ticket-debt-regularization-${Date.now()}`);
    const regularization = buildTicketDebtRegularization(draft, now, id);
    return updateConfig(
      withTicketWorkflowReview(
        {
          ...config,
          debtRegularizations: existing
            ? (config.debtRegularizations ?? []).map((item) =>
                item.id === existing.id
                  ? { ...regularization, createdAt: existing.createdAt }
                  : item,
              )
            : [...(config.debtRegularizations ?? []), regularization],
        },
        draft.year,
        draft.month,
        'manualDebtsReviewed',
        false,
      ),
    );
  };

  return (
    <section
      className="ui3-ticket-restaurante space-y-2"
      id="ticket-restaurante"
    >
      <PageHeader
        helpSections={TICKET_RESTAURANTE_HELP_SECTIONS}
        helpSubtitle="Guía rápida de uso, reglas principales e importaciones del módulo."
        title="Ticket Restaurante"
      />

      <input
        accept=".xlsx,.csv,.tsv"
        className="hidden"
        onChange={(event) => void handleImportFile(event.target.files?.[0] ?? null)}
        ref={fileInputRef}
        type="file"
      />
      <input
        accept=".xlsx,.csv,.tsv"
        className="hidden"
        onChange={(event) => void handlePeopleImportFile(event.target.files?.[0] ?? null)}
        ref={peopleFileInputRef}
        type="file"
      />
      <input
        accept=".xlsx,.csv,.tsv,.pdf"
        className="hidden"
        onChange={(event) => void handleManutencionesImportFile(event.target.files?.[0] ?? null)}
        ref={manutencionesFileInputRef}
        type="file"
      />

      <TicketRestauranteSubviewNav
        activeSubview={activeSubview}
        onChange={navigateToSubview}
        onOpenPrice={() => setIsPriceModalOpen(true)}
        onOpenRules={() => setIsRulesModalOpen(true)}
      />

      {pendingAbsenceMotives.length > 0 && activeSubview !== 'tiposAusencia' && (
        <section aria-label="Importación de ausencias pendiente" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-metro-panel p-3">
          <p className="text-sm text-metro-text">Importación pendiente: {absenceImportFileName}. Clasifica los motivos nuevos antes de confirmar la revisión.</p>
          <ActionButton variant="secondary" onClick={() => setActiveSubview('tiposAusencia')}>Continuar importación</ActionButton>
        </section>
      )}

      {(activeSubview === 'ausencias' || activeSubview === 'manutenciones' || activeSubview === 'deudaManual') && (
        <TicketMonthlyInputReview
          kind={activeSubview === 'ausencias' ? 'absencesReviewed' : activeSubview === 'manutenciones' ? 'manutencionesReviewed' : 'manualDebtsReviewed'}
          orderPeriod={order.period}
          visiblePeriod={activeSubview === 'ausencias' ? absenceList.period : activeSubview === 'manutenciones' ? manutencionList.period : order.period}
          reviewed={activeSubview === 'ausencias' ? workflowReview.absencesReviewed : activeSubview === 'manutenciones' ? workflowReview.manutencionesReviewed : workflowReview.manualDebtsReviewed}
          busy={isWorkflowReviewSaving}
          pendingInput={activeSubview === 'ausencias' ? absencesReviewBlocked : activeSubview === 'manutenciones' ? manutencionesReviewBlocked : false}
          onAlign={() => {
            if (activeSubview === 'ausencias') absenceList.setPeriod(workflowAbsencePeriod);
            if (activeSubview === 'manutenciones') manutencionList.setPeriod(order.period);
          }}
          onReviewChange={(kind, checked) => void handleWorkflowReviewChange(kind, checked)}
          onDiscardPreview={activeSubview === 'manutenciones' && manutencionPreviewRows.length > 0 && !isImportingManutenciones && !isManutencionMonthModalOpen ? () => void discardManutencionPreview() : undefined}
          onNext={() => navigateToSubview(activeSubview === 'ausencias' ? 'manutenciones' : activeSubview === 'manutenciones' ? 'deudaManual' : 'computoMensual')}
        />
      )}

      {activeSubview === null ? (
        <TicketRestauranteWorkflow
          activeCalendars={visibleCalendars.filter((calendar) => calendar.activo).length}
          activePeople={workflowActivePeople}
          absenceCount={workflowAbsenceCount}
          absencePeriodLabel={formatManutencionMonth(workflowAbsencePeriod.year, workflowAbsencePeriod.month)}
          absencesReviewed={workflowReview.absencesReviewed}
          calculation={monthCalculation}
          initialOrderedTickets={config.monthlyOrders?.[`${calculationYear}-${String(calculationMonth).padStart(2, '0')}`]?.totalTickets}
          historicalOrderAmount={(() => {
            const key = `${calculationYear}-${String(calculationMonth).padStart(2, '0')}`;
            const order = config.monthlyOrders?.[key];
            if (!order) return undefined;
            return order.totalAmount + (config.orderMovements ?? []).filter(item => item.year === calculationYear && item.month === calculationMonth).reduce((sum, item) => sum + (item.amount ?? item.tickets * getEffectiveTicketPrice(config, calculationYear, calculationMonth)), 0);
          })()}
          orderRows={config.monthlyOrders?.[`${calculationYear}-${String(calculationMonth).padStart(2, '0')}`]?.rows ?? []}
          orderMovementRows={(config.orderMovements ?? []).filter(item => item.year === calculationYear && item.month === calculationMonth)}
          orderMovementsCount={(config.orderMovements ?? []).filter(item => item.year === calculationYear && item.month === calculationMonth).length}
          orderedTickets={(() => {
            const key = `${calculationYear}-${String(calculationMonth).padStart(2, '0')}`;
            const initial = config.monthlyOrders?.[key];
            if (!initial) return undefined;
            const movements = (config.orderMovements ?? []).filter((item) => item.year === calculationYear && item.month === calculationMonth);
            return initial.totalTickets + movements.reduce((sum, item) => sum + item.tickets, 0);
          })()}
          effectiveTicketPrice={getEffectiveTicketPrice(config, calculationYear, calculationMonth)}
          manutencionCount={workflowManutencionCount}
          manutencionesReviewed={workflowReview.manutencionesReviewed}
          manualDebtCount={(config.manualDebts ?? []).filter((debt) => !debt.cancelledAt).length}
          manualDebtsReviewed={workflowReview.manualDebtsReviewed}
          month={calculationMonth}
          onImportAbsences={() => {
            openWorkflowAbsences();
            requestAbsenceImport();
          }}
          onImportManutenciones={() => {
            openWorkflowManutenciones();
            if (!manutencionesReviewBlocked) manutencionesFileInputRef.current?.click();
          }}
          onPeriodChange={selectWorkflowOrderPeriod}
          onOpenAbsences={openWorkflowAbsences}
          onOpenCalendars={() => setActiveSubview('calendarios')}
          onOpenContribution={() => setActiveSubview('computoCotizacion')}
          onOpenManutenciones={openWorkflowManutenciones}
          onOpenManualDebt={() => setActiveSubview('deudaManual')}
          onOpenMonthlyCalculation={() => setActiveSubview('computoMensual')}
          onOpenPeople={() => setActiveSubview('personas')}
          onOpenPrice={() => setIsPriceModalOpen(true)}
          reviewBusy={isWorkflowReviewSaving}
          absencesReviewBlocked={absencesReviewBlocked}
          manutencionesReviewBlocked={manutencionesReviewBlocked}
          onReviewChange={(kind, checked) => void handleWorkflowReviewChange(kind, checked)}
          year={calculationYear}
        />
      ) : activeSubview === 'calendarios' ? (
        <>
          <CalendarToolbar
            calendars={visibleCalendars}
            draft={calendarDraft}
            editingCalendarId={editingCalendarId}
            onCancel={() => void cancelCalendarEdit()}
            onChange={setCalendarDraft}
            onEdit={(calendar) => void editCalendar(calendar)}
            onRemove={removeCalendarAndPeople}
            onSave={saveCalendar}
            onToggleActive={handleToggleCalendarActive}
            onYearChange={handleYearChange}
            selectedCalendar={selectedCalendar ?? undefined}
            selectedCalendarId={selectedCalendarId}
            setSelectedCalendarId={handleSelectedCalendarChange}
            setYear={setYear}
            year={year}
          />

          <div className="rounded-2xl border border-metro-border bg-metro-panel p-3 shadow-card">
            <div className="mb-2 flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-metro-text">
                  <CalendarDays className="h-4 w-4 text-metro-red" />
                  Vista anual {year}
                </h3>
                <p className="text-xs text-metro-muted">
                  Selecciona todas las fechas necesarias y guarda una sola vez al terminar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {calendarDaysDirty ? (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-bold text-amber-300">
                    Cambios sin guardar
                  </span>
                ) : selectedCalendar ? (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-300">
                    Guardado
                  </span>
                ) : null}
                <Legend />
                <button
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-metro-border bg-metro-surface px-3 text-xs font-semibold text-metro-text hover:border-metro-red disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!selectedCalendar || !calendarDaysDirty || isSavingCalendarDays}
                  onClick={() => void discardCalendarDays()}
                  type="button"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Descartar
                </button>
                <button
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-metro-red px-3 text-xs font-semibold text-white hover:bg-metro-dark disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!selectedCalendar || !calendarDaysDirty || isSavingCalendarDays}
                  onClick={() => void saveCalendarDays()}
                  type="button"
                >
                  <Save className="h-3.5 w-3.5" />
                  {isSavingCalendarDays ? 'Guardando…' : 'Guardar cambios'}
                </button>
              </div>
            </div>

            <FloatingSaveAction
              onSave={saveCalendarDays}
              pendingLabel="Calendario con cambios pendientes"
              saving={isSavingCalendarDays}
              visible={Boolean(selectedCalendar && calendarDaysDirty)}
            />

            {selectedCalendar ? (
              <div className="grid gap-2 lg:grid-cols-3">
                {yearCalendar.map((month) => (
                  <MonthCalendar
                    key={month.mes}
                    monthName={month.nombre}
                    leadingBlanks={month.blancosIniciales}
                    days={month.dias}
                    onToggleDay={handleToggleDay}
                  />
                ))}
              </div>
            ) : (
              <EmptyCalendar />
            )}
          </div>
        </>
      ) : activeSubview === 'personas' ? (
        <PeoplePanel
          calendars={visibleCalendars}
          employees={employees.filter((employee) => !employee.deletedAt)}
          draft={personDraft}
          editingPersonId={editingPersonId}
          onCancel={resetPersonForm}
          onChange={setPersonDraft}
          onEdit={editPerson}
          importMessage={peopleImportMessage}
          exportPayload={{
            title: 'Personas Ticket Restaurante',
            filename: 'ticket-restaurante-personas',
            columns: ticketPersonExportColumns(visibleCalendars),
            rows: visiblePeople,
          }}
          onExportModel={() =>
            exportCsv('modelo-personas-ticket-restaurante.csv', PEOPLE_EXPORT_HEADERS, [])
          }
          onImport={() => peopleFileInputRef.current?.click()}
          onRemove={handleRemovePerson}
          onSave={savePerson}
          people={visiblePeople}
        />
      ) : activeSubview === 'computoMensual' ? (
        <>
          <CalculationPanel
          absences={calculationAbsences}
          calendars={visibleCalendars}
          calculation={monthCalculation}
          config={config}
          mode="monthly"
          month={calculationMonth}
          exportPayload={{
            title: 'Cómputo mensual Ticket Restaurante',
            filename: `Computo_${MONTH_OPTIONS[calculationMonth - 1]?.label ?? calculationMonth}_${calculationYear}`,
            columns: monthlyCalculationExportColumns(
              config,
              calculationYear,
              calculationMonth,
              calculationAbsences,
            ),
            rows: sortMonthlyCalculationRows(monthCalculation.rows),
            rowGroupValue: (row) => row.calendario,
            filterLabel: buildFilterLabel([
              ['Mes', calculationMonth],
              ['Año', calculationYear],
            ]),
            formatPreset: 'ticket-restaurante-monthly',
          }}
          onMonthChange={order.setMonth}
          onNextMonth={() => order.moveMonth(1)}
          onPreviousMonth={() => order.moveMonth(-1)}
          onUpdateConfig={updateConfig}
          onYearChange={order.setYear}
          year={calculationYear}
          />
          <TicketRestauranteManualPeoplePanel
            config={config}
            employees={employees}
            month={calculationMonth}
            onUpdateConfig={updateConfig}
            regularPeople={visiblePeople}
            year={calculationYear}
          />
        </>
      ) : activeSubview === 'computoCotizacion' ? (
        <CalculationPanel
          absences={calculationAbsences}
          calendars={visibleCalendars}
          calculation={contributionCalculation}
          config={config}
          mode="contribution"
          month={contributionMonth}
          exportPayload={{
            title: 'Cómputo cotización Ticket Restaurante',
            filename: `Computo_${MONTH_OPTIONS[contributionMonth - 1]?.label ?? contributionMonth}_Base_Cotizacion_y_Retribucion_${contributionYear}`,
            columns: contributionCalculationExportColumns(
              getEffectiveTicketPrice(config, contributionYear, contributionMonth),
            ),
            rows: sortContributionCalculationRows(contributionCalculation.rows),
            rowGroupValue: (row) => row.calendario,
            filterLabel: buildFilterLabel([
              ['Mes', contributionMonth],
              ['Año', contributionYear],
            ]),
            formatPreset: 'ticket-restaurante-contribution',
          }}
          onMonthChange={contribution.setMonth}
          onNextMonth={() => contribution.moveMonth(1)}
          onPreviousMonth={() => contribution.moveMonth(-1)}
          onYearChange={contribution.setYear}
          year={contributionYear}
        />
      ) : activeSubview === 'ausencias' ? (
        <AbsencesTable
          orderMonth={calculationMonth}
          orderYear={calculationYear}
          absences={visibleAbsences}
          exportPayload={{
            title: 'Ausencias Ticket Restaurante',
            filename: `ticket-restaurante-ausencias-${absenceYear}-${String(absenceMonth).padStart(2, '0')}`,
            columns: absenceExportColumns,
            rows: visibleAbsences,
            filterLabel: buildFilterLabel([
              ['Mes', absenceMonth],
              ['Año', absenceYear],
            ]),
          }}
          importMessage={importMessage}
          month={absenceMonth}
          onEdit={editAbsence}
          onExportModel={() =>
            exportCsv('modelo-ausencias-ticket-restaurante.csv', ABSENCE_MODEL_HEADERS, [])
          }
          onImport={requestAbsenceImport}
          onOpenRules={() => setActiveSubview('tiposAusencia')}
          onMonthChange={absenceList.setMonth}
          onNextMonth={() => absenceList.moveMonth(1)}
          onPreviousMonth={() => absenceList.moveMonth(-1)}
          onRemove={handleRemoveAbsence}
          onYearChange={absenceList.setYear}
          year={absenceYear}
        />
      ) : activeSubview === 'tiposAusencia' ? (
        <TicketRestauranteAbsenceTypesPanel
          absences={absences}
          config={config}
          pendingMotives={pendingAbsenceMotives}
          onCancelImport={() => {
            pendingAbsenceFile.current = null;
            setPendingAbsenceMotives([]);
            setImportMessage('Importación cancelada.');
            setActiveSubview('ausencias');
          }}
          onSave={async (rules: TicketAbsenceTypeRule[]) => {
            // Solo se persiste la configuración. Las decisiones individuales
            // y las ausencias históricas no se reescriben.
            const configResult = await updateConfig({
              ...useTicketRestauranteStore.getState().config,
              absenceTypeRules: rules,
            });
            if (!configResult.ok) {
              toast.error(configResult.message ?? 'No se han podido guardar las reglas de ausencia.');
              return;
            }
            toast.success('Reglas de ausencia guardadas.');
            const file = pendingAbsenceFile.current;
            if (file && getUnconfiguredAbsenceMotives(pendingAbsenceMotives.map((motivo) => ({ motivo })), rules).length === 0) {
              setActiveSubview('ausencias');
              await handleImportFile(file, rules);
            }
          }}
        />
      ) : activeSubview === 'manutenciones' ? (
        <ManutencionesPanel
          importFileName={manutencionImportFileName}
          importMessage={manutencionImportMessage}
          manualDate={manualManutencionDate}
          manualEmployee={manualManutencionEmployee}
          manutenciones={visibleManutenciones}
          month={manutencionMonth}
          onAddManual={addManualManutencionPreviewRow}
          onExportModel={() =>
            exportCsv(
              'modelo-manutenciones-ticket-restaurante.csv',
              MANUTENCIONES_MODEL_HEADERS,
              [],
            )
          }
          onImport={() => manutencionesFileInputRef.current?.click()}
          onMonthChange={manutencionList.setMonth}
          onNextMonth={() => manutencionList.moveMonth(1)}
          onPreviousMonth={() => manutencionList.moveMonth(-1)}
          onManualDateChange={setManualManutencionDate}
          onManualEmployeeChange={setManualManutencionEmployee}
          onPreviewChange={(rows) =>
            setManutencionPreviewRows(validateTicketManutencionPreviewRows(rows))
          }
          onRemove={handleRemoveManutencion}
          onSavePreview={saveManutencionPreview}
          onYearChange={manutencionList.setYear}
          previewRows={manutencionPreviewRows}
          ticketPeople={visiblePeople}
          year={manutencionYear}
        />
      ) : activeSubview === 'deudaManual' ? (
        <TicketRestauranteManualDebtPanel
          calculation={monthCalculation}
          debts={config.manualDebts ?? []}
          regularizations={config.debtRegularizations ?? []}
          month={calculationMonth}
          onCancel={cancelManualDebt}
          onCreate={createManualDebt}
          onUpdate={updateManualDebt}
          onSaveRegularization={saveDebtRegularization}
          onMonthChange={order.setMonth}
          onYearChange={order.setYear}
          onPreviousMonth={() => order.moveMonth(-1)}
          onNextMonth={() => order.moveMonth(1)}
          people={visiblePeople}
          year={calculationYear}
        />
      ) : activeSubview === 'balanceAnual' ? (
        <TicketRestauranteAnnualBalance
          absences={absences}
          calendars={visibleCalendars}
          config={config}
          employees={employees}
          manutenciones={manutenciones}
          people={people}
          onUpdateConfig={updateConfig}
        />
      ) : null}

      {isAbsenceImportHelpOpen ? (
        <TicketRestauranteAbsenceImportHelpModal
          onClose={() => setIsAbsenceImportHelpOpen(false)}
          onSelectFile={() => {
            setIsAbsenceImportHelpOpen(false);
            if (!absencesReviewBlocked) fileInputRef.current?.click();
          }}
        />
      ) : null}

      {isManutencionMonthModalOpen ? (
        <TicketRestauranteManutencionMonthModal
          month={manutencionImputationMonth}
          onClose={() => setIsManutencionMonthModalOpen(false)}
          onMoveMonth={manutencionImputation.moveMonth}
          onSave={confirmSaveManutencionPreview}
          year={manutencionImputationYear}
        />
      ) : null}

      {isPriceModalOpen ? (
        <TicketPriceModal
          config={config}
          onClose={() => setIsPriceModalOpen(false)}
          onSave={async (nextConfig) => {
            const result = await updateConfig(nextConfig);
            if (!result.ok) {
              await alert(result.message ?? 'No se ha podido guardar el precio del ticket.');
              return;
            }
            setIsPriceModalOpen(false);
          }}
        />
      ) : null}

      {isRulesModalOpen ? (
        <TicketRulesModal
          config={config}
          onClose={() => setIsRulesModalOpen(false)}
          onSave={async (nextConfig) => {
            const result = await updateConfig(nextConfig);
            if (!result.ok) {
              await alert(result.message ?? 'No se han podido guardar las reglas de cálculo.');
              return;
            }
            setIsRulesModalOpen(false);
          }}
        />
      ) : null}

      {peopleImportPreview ? (
        <TicketRestaurantePeopleImportModal
          calendars={visibleCalendars}
          currentPeople={visiblePeople}
          fileName={peopleImportFileName}
          onCancel={() => {
            setPeopleImportPreview(null);
            setPeopleImportFileName('');
          }}
          onConfirm={() => void confirmPeopleImport()}
          result={peopleImportPreview}
          saving={isPeopleImportSaving}
        />
      ) : null}

      {isPreviewOpen ? (
        <AbsencePreviewModal
          fileName={absenceImportFileName}
          onAdd={addPreviewRow}
          onCancel={() => {
            setIsPreviewOpen(false);
            setEditingAbsenceId(null);
            setPreviewRows([]);
          }}
          onChange={updatePreviewRow}
          onRemove={removePreviewRow}
          onSave={savePreviewRows}
          rows={previewRows}
          saving={isAbsenceSaving}
        />
      ) : null}
      {dialogNode}
    </section>
  );
}
