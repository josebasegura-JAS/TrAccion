import { Eye, FileText, Mail, RotateCcw, Upload, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildEspecialesHtmlBody,
  buildEspecialesSubject,
  buildTurnosPath,
  detectYearFromText,
  EMPTY_ESPECIAL_RECIPIENT_DRAFT,
  EMPTY_ESPECIAL_SERVICE_DRAFT,
  normalizeTimeInput,
  parseOutlookMsg,
  splitEspecialRecipients,
  type EspecialRecipient,
  type EspecialRecipientDraft,
  type EspecialRecipientType,
  type EspecialServiceDraft,
} from '../domain/especiales';
import { useEspecialesStore } from '../store/useEspecialesStore';
import type { ExportColumn } from '../../../shared/export/types';
import { ExportPrintButtons } from '../../../shared/print/ExportPrintButtons';
import { withSharedModuleLocks } from '../../../services/sharedModuleLock';
import type { ModuleHelpSection } from '../../../components/ModuleHelp';
import { ActionButton } from '../../../components/ui/ActionButton';
import { FieldLabel, Input, Textarea } from '../../../components/ui/Field';
import { PageHeader } from '../../../components/ui/PageHeader';
import { InlineSaveFeedback } from '../../../components/InlineSaveFeedback';
import { CompactTable, CompactTableBody, CompactTableEmpty, CompactTableHead } from '../../../shared/table/CompactTable';

const ESPECIALES_HELP_SECTIONS: ModuleHelpSection[] = [
  {
    title: 'Para qué sirve',
    body: 'Genera el correo Outlook con el que se avisa de que los turnos de conducción de un Servicio Especial ya están publicados en la intranet, con un cuerpo de mensaje fijo (evento, ruta a los turnos en Excel y enlace/nombre en intranet) y gestión de destinatarios Para/CC.',
  },
  {
    title: 'Datos del servicio',
    items: [
      'Evento, fecha y hora identifican el servicio especial; la fecha se usa además para calcular el año que se muestra en el correo y en la ruta de turnos.',
      'Si no se indica una ruta a mano, se propone automáticamente "G:\\DC\\PAS_TURNOS_RRLL\\<año>\\TURNOS" con el año detectado de la fecha o, si falta, del propio texto del evento.',
      'El campo "aparecerá en la Intranet como" añade un párrafo aclaratorio en el correo con el nombre exacto que tiene el evento en la intranet.',
    ],
  },
  {
    title: 'Importar un .msg para rellenar automáticamente',
    items: [
      'Se puede arrastrar o seleccionar un correo .msg de Outlook para detectar automáticamente evento, fecha, hora, una ruta de red (si aparece en el texto) y el nombre del evento en la intranet.',
      'Es una ayuda para rellenar más rápido: conviene revisar los campos detectados antes de generar el correo, porque la detección es por patrones de texto y puede no acertar siempre.',
    ],
  },
  {
    title: 'Destinatarios y borrador',
    items: [
      'Los destinatarios se guardan como libreta reutilizable, cada uno marcado como "Para" o "CC".',
      'Antes de abrir Outlook revisa el asunto, los destinatarios Para/CC y el cuerpo HTML. Si editas el cuerpo a mano, los cambios en los datos del servicio no lo regeneran automáticamente.',
      '"Limpiar formulario" vacía los datos del servicio introducidos, sin tocar la libreta de destinatarios guardada.',
    ],
  },
  {
    title: 'Flujo recomendado',
    ordered: true,
    items: [
      'Completar manualmente los datos del servicio o importar un .msg para rellenarlos automáticamente.',
      'Revisar destinatarios, asunto y previsualización HTML antes de generar el correo.',
      'Crear el borrador Outlook cuando la información esté validada.',
      'Usar el borrador generado como base para el envío final.',
    ],
  },
];

const recipientExportColumns: ExportColumn<EspecialRecipient>[] = [
  { key: 'name', header: 'Nombre', value: (recipient) => recipient.name },
  { key: 'email', header: 'Email', value: (recipient) => recipient.email },
  { key: 'type', header: 'Tipo', value: (recipient) => (recipient.type === 'to' ? 'Para' : 'CC') },
];

function toRecipientDraft(recipient: EspecialRecipient): EspecialRecipientDraft {
  return {
    name: recipient.name,
    email: recipient.email,
    type: recipient.type,
  };
}

function sortRecipients(items: EspecialRecipient[]): EspecialRecipient[] {
  return [...items].sort((first, second) =>
    first.name.localeCompare(second.name, 'es', { sensitivity: 'base', numeric: true }),
  );
}

type OutlookDraftApi = {
  createDraft: (payload: EspecialOutlookDraftPayload) => Promise<EspecialOutlookDraftResult>;
};

function getOutlookDraftApi(): OutlookDraftApi | null {
  if (typeof window === 'undefined') {
    return null;
  }

  if (window.traccion?.createOutlookDraft) {
    return {
      createDraft: (payload) => window.traccion!.createOutlookDraft(payload),
    };
  }

  if (window.rrllOutlook?.createDraft) {
    return {
      createDraft: (payload) =>
        window.rrllOutlook!.createDraft({
          subject: payload.subject,
          htmlBody: payload.html,
          to: payload.to.join(';'),
          cc: payload.cc.join(';'),
        }),
    };
  }

  return null;
}

export function EspecialesPage() {
  const {
    recipients,
    load,
    createRecipientWithConcurrencyCheck,
    updateRecipientWithConcurrencyCheck,
    removeRecipientWithConcurrencyCheck,
  } = useEspecialesStore();
  const [serviceDraft, setServiceDraft] = useState<EspecialServiceDraft>(
    EMPTY_ESPECIAL_SERVICE_DRAFT,
  );
  const [recipientDraft, setRecipientDraft] = useState<EspecialRecipientDraft>(
    EMPTY_ESPECIAL_RECIPIENT_DRAFT,
  );
  const [editingRecipientId, setEditingRecipientId] = useState<string | null>(null);
  const [editingRecipientType, setEditingRecipientType] = useState<EspecialRecipientType>('to');
  const [messageFile, setMessageFile] = useState<File | null>(null);
  const [msgStatus, setMsgStatus] = useState('');
  const [msgStatusIsError, setMsgStatusIsError] = useState(false);
  const [outlookStatus, setOutlookStatus] = useState('');
  const [outlookStatusTone, setOutlookStatusTone] = useState<'neutral' | 'success' | 'error'>(
    'neutral',
  );
  const [isDropActive, setIsDropActive] = useState(false);
  const [isGeneratingDraft, setIsGeneratingDraft] = useState(false);
  const [isImportingMessage, setIsImportingMessage] = useState(false);
  const importVersionRef = useRef(0);
  const [hasOutlookApi, setHasOutlookApi] = useState(() => Boolean(getOutlookDraftApi()));
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const refreshOutlookApiStatus = () => {
      setHasOutlookApi(Boolean(getOutlookDraftApi()));
    };

    refreshOutlookApiStatus();
    const retryTimers = [100, 500, 1500].map((delay) =>
      window.setTimeout(refreshOutlookApiStatus, delay),
    );

    return () => {
      retryTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  const recipientGroups = useMemo(() => splitEspecialRecipients(recipients), [recipients]);
  const generatedPreviewHtml = useMemo(() => buildEspecialesHtmlBody(serviceDraft), [serviceDraft]);
  const [editedPreviewHtml, setEditedPreviewHtml] = useState(generatedPreviewHtml);
  const [hasEditedPreview, setHasEditedPreview] = useState(false);

  useEffect(() => {
    if (hasEditedPreview) {
      return;
    }

    setEditedPreviewHtml(generatedPreviewHtml);
    if (previewRef.current && previewRef.current.innerHTML !== generatedPreviewHtml) {
      previewRef.current.innerHTML = generatedPreviewHtml;
    }
  }, [generatedPreviewHtml, hasEditedPreview]);
  const previewHtml = hasEditedPreview ? editedPreviewHtml : generatedPreviewHtml;
  const subject = useMemo(() => buildEspecialesSubject(serviceDraft), [serviceDraft]);
  const draftUnavailableReason = useMemo(() => {
    if (isImportingMessage) return 'la importación del mensaje está en curso';
    if (!recipientGroups.to.length) {
      return 'falta al menos un destinatario válido en Para';
    }
    if (!serviceDraft.evento.trim()) {
      return 'falta evento';
    }
    if (!hasOutlookApi) {
      return 'falta API Outlook';
    }
    return '';
  }, [hasOutlookApi, isImportingMessage, recipientGroups.to.length, serviceDraft.evento]);

  const setField = (field: keyof EspecialServiceDraft, value: string) => {
    setServiceDraft((current) => ({ ...current, [field]: value }));
  };

  const resetPreview = () => {
    setHasEditedPreview(false);
    setEditedPreviewHtml(generatedPreviewHtml);
    if (previewRef.current) {
      previewRef.current.innerHTML = generatedPreviewHtml;
    }
  };

  const updatePreviewHtml = () => {
    const html = previewRef.current?.innerHTML ?? '';
    setHasEditedPreview(true);
    setEditedPreviewHtml(html);
  };

  const resetForm = () => {
    importVersionRef.current += 1;
    setIsImportingMessage(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setServiceDraft(EMPTY_ESPECIAL_SERVICE_DRAFT);
    setMessageFile(null);
    setMsgStatus('');
    setMsgStatusIsError(false);
    setOutlookStatus('');
    setOutlookStatusTone('neutral');
    setHasEditedPreview(false);
  };

  const saveRecipient = (type?: EspecialRecipientType) => {
    const draft = {
      ...recipientDraft,
      type: editingRecipientId ? editingRecipientType : (type ?? recipientDraft.type),
    };
    const expectedUpdatedAt = editingRecipientId
      ? (recipients.find((recipient) => recipient.id === editingRecipientId)?.updatedAt ?? null)
      : null;

    void (async () => {
      try {
        const result = await withSharedModuleLocks(
          [{ module: 'especiales', label: 'Especiales' }],
          () =>
            editingRecipientId
              ? updateRecipientWithConcurrencyCheck(editingRecipientId, draft, expectedUpdatedAt)
              : createRecipientWithConcurrencyCheck(draft),
        );

        if (!result.ok) {
          setOutlookStatus(result.message ?? 'No se ha podido guardar el destinatario.');
          setOutlookStatusTone('error');
          return;
        }

        setRecipientDraft(EMPTY_ESPECIAL_RECIPIENT_DRAFT);
        setEditingRecipientId(null);
        setEditingRecipientType('to');
        setOutlookStatus('');
        setOutlookStatusTone('neutral');
      } catch (error) {
        setOutlookStatus(
          error instanceof Error ? error.message : 'No se ha podido guardar el destinatario.',
        );
        setOutlookStatusTone('error');
      }
    })();
  };

  const editRecipient = (recipient: EspecialRecipient) => {
    setRecipientDraft(toRecipientDraft(recipient));
    setEditingRecipientId(recipient.id);
    setEditingRecipientType(recipient.type);
  };

  const deleteRecipient = (recipientId: string) => {
    const expectedUpdatedAt =
      recipients.find((recipient) => recipient.id === recipientId)?.updatedAt ?? null;
    void (async () => {
      try {
        const result = await withSharedModuleLocks(
          [{ module: 'especiales', label: 'Especiales' }],
          () => removeRecipientWithConcurrencyCheck(recipientId, expectedUpdatedAt),
        );
        if (!result.ok) {
          setOutlookStatus(result.message);
          setOutlookStatusTone('error');
          return;
        }
        if (editingRecipientId === recipientId) {
          setRecipientDraft(EMPTY_ESPECIAL_RECIPIENT_DRAFT);
          setEditingRecipientId(null);
          setEditingRecipientType('to');
        }
      } catch (error) {
        setOutlookStatus(
          error instanceof Error ? error.message : 'No se ha podido eliminar el destinatario.',
        );
        setOutlookStatusTone('error');
      }
    })();
  };

  const importMessage = async (file = messageFile) => {
    if (!file) {
      setMsgStatus('Selecciona o arrastra primero un archivo .msg.');
      setMsgStatusIsError(true);
      return;
    }

    const version = ++importVersionRef.current;
    setIsImportingMessage(true);
    setMsgStatus('Importando mensaje…');
    setMsgStatusIsError(false);
    try {
      const parsed = await parseOutlookMsg(file);
      if (version !== importVersionRef.current) return;
      if (!parsed.ok || !parsed.data) {
        setMsgStatus(parsed.message || 'No se ha podido interpretar el mensaje.');
        setMsgStatusIsError(true);
        return;
      }

      const data = parsed.data;
      const year = detectYearFromText(`${data.subject} ${data.fecha}`);
      setHasEditedPreview(false);
      setServiceDraft((current) => ({
        ...current,
        evento: data.evento || data.subject || current.evento,
        fecha: data.fecha || current.fecha,
        hora: normalizeTimeInput(data.hora) || current.hora,
        enlace: data.intranetParagraph || data.intranetName || data.enlace || current.enlace,
        ruta: data.ruta || buildTurnosPath(year) || current.ruta,
        msgSubject: data.subject || current.msgSubject,
      }));

      if (parsed.hasMainData) {
        setMsgStatus('Mensaje importado correctamente');
        setMsgStatusIsError(false);
      } else if (parsed.partial) {
        setMsgStatus(
          'Mensaje importado parcialmente. Revisa los campos antes de generar el borrador.',
        );
        setMsgStatusIsError(true);
      } else {
        setMsgStatus('No se ha podido interpretar el mensaje.');
        setMsgStatusIsError(true);
      }
    } catch (error) {
      if (version !== importVersionRef.current) return;
      setMsgStatus(error instanceof Error ? error.message : 'No se ha podido interpretar el mensaje.');
      setMsgStatusIsError(true);
    } finally {
      if (version === importVersionRef.current) setIsImportingMessage(false);
    }
  };

  const handleSelectedFile = (file: File | null) => {
    setMessageFile(file);
    if (!file) {
      importVersionRef.current += 1;
      setIsImportingMessage(false);
      setMsgStatus('');
      setMsgStatusIsError(false);
      return;
    }

    setMsgStatus(`Archivo listo: ${file.name}`);
    setMsgStatusIsError(false);
    void importMessage(file);
  };

  const createOutlookDraft = async () => {
    if (draftUnavailableReason) {
      setOutlookStatus(`No se puede generar el borrador: ${draftUnavailableReason}.`);
      setOutlookStatusTone('error');
      return;
    }

    setIsGeneratingDraft(true);
    setOutlookStatus('Preparando borrador...');
    setOutlookStatusTone('neutral');

    try {
      const currentPreviewHtml = previewRef.current?.innerHTML || previewHtml;
      const payload = {
        subject,
        html: currentPreviewHtml,
        to: recipientGroups.to.map((recipient) => recipient.email),
        cc: recipientGroups.cc.map((recipient) => recipient.email),
      };
      setOutlookStatus('Llamando a Outlook...');
      const outlookApi = getOutlookDraftApi();
      if (!outlookApi) {
        throw new Error(
          'API Outlook no disponible. Abre TrAcción desde Electron, no desde el navegador.',
        );
      }
      const result = await outlookApi.createDraft(payload);
      if (!result?.ok) {
        throw new Error(result?.message || 'Outlook no disponible');
      }
      setOutlookStatus('Borrador abierto en Outlook. El correo no se ha enviado.');
      setOutlookStatusTone('success');
    } catch (error) {
      setOutlookStatus(
        `Error al abrir Outlook: ${error instanceof Error ? error.message : 'error desconocido'}`,
      );
      setOutlookStatusTone('error');
    } finally {
      setIsGeneratingDraft(false);
    }
  };

  return (
    <section className="space-y-4" id="especiales">
      <PageHeader
        title="Especiales"
        status={<InlineSaveFeedback />}
        helpSections={ESPECIALES_HELP_SECTIONS}
        helpSubtitle="Guía rápida de comunicaciones Outlook, destinatarios, plantilla HTML y mensajes .msg."
        actions={
          <>
            <ActionButton
              variant="outlook"
              iconOnly={false}
              disabled={Boolean(draftUnavailableReason) || isGeneratingDraft}
              onClick={() => void createOutlookDraft()}
              size="sm"
            >
              {isGeneratingDraft ? 'Generando borrador…' : 'Generar borrador en Outlook'}
            </ActionButton>
            <ActionButton
              variant="secondary"
              icon={RotateCcw}
              iconOnly={false}
              onClick={resetForm}
              disabled={isGeneratingDraft}
              size="sm"
            >
              Limpiar formulario
            </ActionButton>
          </>
        }
      />

      <div className="space-y-4 rounded-[1.4rem] border border-metro-border/80 bg-[linear-gradient(180deg,rgba(24,43,67,0.97),rgba(18,34,54,0.95))] p-4 shadow-[0_18px_42px_rgba(2,8,23,0.24)]">
        <div
          className={`rounded-[1.15rem] border-2 border-dashed p-4 transition ${
            isDropActive
              ? 'border-sky-400/70 bg-sky-500/10 shadow-[0_0_0_1px_rgba(56,189,248,0.18)]'
              : 'border-sky-400/20 bg-sky-500/5'
          }`}
          onDragEnter={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setIsDropActive(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setIsDropActive(false);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setIsDropActive(false);
            const files = Array.from(event.dataTransfer.files || []);
            const file = files.find((item) => /\.msg$/i.test(item.name));
            if (!file) {
              setMsgStatus(
                'Si el arrastre directo desde Outlook no funciona, guarda primero el correo como archivo .msg.',
              );
              setMsgStatusIsError(true);
              return;
            }
            handleSelectedFile(file);
          }}
        >
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-sky-400/20 bg-sky-500/12 text-sky-200">
                <Mail size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-metro-text">Importar correo del servicio especial</h3>
                <p className="text-sm text-metro-muted">Arrastra aquí el archivo .msg o selecciónalo manualmente para rellenar el formulario.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton
                variant="secondary"
                icon={Upload}
                iconOnly={false}
                onClick={() => fileInputRef.current?.click()}
              >
                Seleccionar mensaje (.msg)
              </ActionButton>
              {messageFile && msgStatusIsError && <ActionButton variant="secondary" disabled={isImportingMessage} onClick={() => void importMessage()}>Reintentar importación</ActionButton>}
            </div>
          </div>
          <input
            ref={fileInputRef}
            accept=".msg"
            className="hidden"
            onChange={(event) => { handleSelectedFile(event.target.files?.[0] ?? null); event.target.value = ''; }}
            type="file"
          />
          {(messageFile || msgStatus) && (
            <div role="status" aria-live="polite" className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
              {messageFile ? (
                <span className="rounded-full border border-sky-400/20 bg-sky-500/10 px-3 py-1 text-sky-100">
                  Archivo: {messageFile.name}
                </span>
              ) : null}
              {msgStatus ? (
                <span
                  className={`rounded-full border px-3 py-1 ${
                    isImportingMessage
                      ? 'border-metro-border text-metro-muted'
                      : msgStatusIsError
                      ? 'border-red-400/30 bg-red-500/10 text-red-200'
                      : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                  }`}
                >
                  {msgStatus}
                </span>
              ) : null}
            </div>
          )}
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
          <div className="min-w-0 space-y-4">
            <div className="rounded-[1.2rem] border border-metro-border/80 bg-metro-panel/45 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-sky-400/20 bg-sky-500/10 text-sky-200">
                    <FileText size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-metro-text">Datos del servicio especial</h3>
                    <p className="text-xs text-metro-muted">Completa o revisa los datos detectados antes de generar el correo.</p>
                  </div>
                </div>
                <span className="rounded-full border border-metro-border bg-metro-surface px-3 py-1 text-xs font-semibold text-metro-muted">
                  Año detectado: {detectYearFromText(`${serviceDraft.evento} ${serviceDraft.fecha} ${serviceDraft.enlace}`) || '—'}
                </span>
              </div>

              <div className="grid gap-3 lg:grid-cols-12">
                <FieldLabel className="lg:col-span-6">
                  Evento <span className="text-metro-red">*</span>
                  <Input
                    required
                    onChange={(event) => setField('evento', event.target.value)}
                    placeholder="Nombre del evento"
                    value={serviceDraft.evento}
                  />
                </FieldLabel>
                <FieldLabel className="lg:col-span-3">
                  Fecha
                  <Input
                    onChange={(event) => setField('fecha', event.target.value)}
                    placeholder="DD/MM/AAAA"
                    type="date"
                    value={serviceDraft.fecha}
                  />
                </FieldLabel>
                <FieldLabel className="lg:col-span-3">
                  Hora
                  <Input
                    onChange={(event) => setField('hora', event.target.value)}
                    placeholder="HH:mm"
                    type="time"
                    value={serviceDraft.hora}
                  />
                </FieldLabel>
                <FieldLabel className="lg:col-span-12">
                  Texto intranet del servicio especial
                  <Input
                    onChange={(event) =>
                      setServiceDraft((current) => ({
                        ...current,
                        enlace: event.target.value,
                      }))
                    }
                    placeholder="Ej.: BEC Alejandro Sanz Obra Lutxana Vía 2 Domingo"
                    value={serviceDraft.enlace}
                  />
                </FieldLabel>
                <FieldLabel className="lg:col-span-12">
                  Ruta común / ubicación de turnos
                  <Input
                    onChange={(event) => setField('ruta', event.target.value)}
                    placeholder="\\servidor\carpeta\..."
                    value={serviceDraft.ruta}
                  />
                </FieldLabel>
                <FieldLabel className="lg:col-span-12">
                  Observaciones internas (opcional)
                  <Textarea
                    onChange={(event) => setField('observaciones', event.target.value)}
                    placeholder="Solo para uso interno"
                    rows={2}
                    value={serviceDraft.observaciones}
                  />
                </FieldLabel>
              </div>
            </div>

            <div className="rounded-[1.2rem] border border-metro-border/80 bg-metro-panel/45 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-cyan-400/20 bg-cyan-500/10 text-cyan-200">
                    <Users size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-metro-text">Destinatarios</h3>
                    <p className="text-xs text-metro-muted">Gestiona las listas Para y CC sin salir de la misma pantalla.</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-metro-muted">
                  <span className="rounded-full border border-metro-border bg-metro-surface px-3 py-1">Para: {recipientGroups.to.length}</span>
                  <span className="rounded-full border border-metro-border bg-metro-surface px-3 py-1">CC: {recipientGroups.cc.length}</span>
                </div>
              </div>

              <div className="grid gap-3 2xl:grid-cols-2">
                <RecipientTable
                  items={sortRecipients(recipientGroups.to)}
                  onDelete={deleteRecipient}
                  onEdit={editRecipient}
                  title="Para"
                />
                <RecipientTable
                  items={sortRecipients(recipientGroups.cc)}
                  onDelete={deleteRecipient}
                  onEdit={editRecipient}
                  title="Con copia (CC)"
                />

                <div className="rounded-xl border border-metro-border/80 bg-metro-surface/45 p-3 2xl:col-span-2">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-metro-text">Destinatario</h4>
                      <p className="text-[11px] text-metro-muted">{editingRecipientId ? `Editando ${editingRecipientType === 'to' ? 'Para' : 'CC'}` : 'Alta rápida de destinatarios'}</p>
                    </div>
                    {editingRecipientId ? (
                      <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-100">
                        Edición
                      </span>
                    ) : null}
                  </div>

                  <div className="space-y-3">
                    <FieldLabel>
                      Nombre
                      <Input
                        onChange={(event) =>
                          setRecipientDraft((current) => ({ ...current, name: event.target.value }))
                        }
                        value={recipientDraft.name}
                      />
                    </FieldLabel>
                    <FieldLabel>
                      Email
                      <Input
                        onChange={(event) =>
                          setRecipientDraft((current) => ({ ...current, email: event.target.value }))
                        }
                        type="email"
                        value={recipientDraft.email}
                      />
                    </FieldLabel>
                    <div className="flex flex-wrap gap-2">
                      <ActionButton variant="save" iconOnly={false} onClick={() => saveRecipient('to')} size="sm">
                        {editingRecipientId ? 'Guardar cambios' : 'Añadir a Para'}
                      </ActionButton>
                      {!editingRecipientId && (
                        <ActionButton
                          variant="secondary"
                          iconOnly={false}
                          onClick={() => saveRecipient('cc')}
                          size="sm"
                        >
                          Añadir a CC
                        </ActionButton>
                      )}
                      <ActionButton
                        variant="secondary"
                        iconOnly={false}
                        onClick={() => {
                          setRecipientDraft(EMPTY_ESPECIAL_RECIPIENT_DRAFT);
                          setEditingRecipientId(null);
                          setEditingRecipientType('to');
                        }}
                        size="sm"
                      >
                        Cancelar
                      </ActionButton>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {outlookStatus && (
              <p role="status" aria-live="polite"
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                  outlookStatusTone === 'success'
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : outlookStatusTone === 'error'
                      ? 'border-red-400/30 bg-metro-red/10 text-red-200'
                      : 'border-metro-border bg-metro-surface text-metro-muted'
                }`}
              >
                {outlookStatus}
              </p>
            )}
          </div>

          <aside className="min-w-0">
            <div className="rounded-[1.2rem] border border-metro-border/80 bg-metro-panel/45 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
              <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-blue-400/20 bg-blue-500/10 text-blue-200">
                    <Eye size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-metro-text">Vista previa del correo</h3>
                    <p className="text-xs font-semibold text-metro-muted">Asunto: {subject}</p>
                  </div>
                </div>
                <ActionButton
                  variant="secondary"
                  iconOnly={false}
                  disabled={!hasEditedPreview}
                  onClick={resetPreview}
                  size="sm"
                >
                  Regenerar vista previa
                </ActionButton>
              </div>

              <dl className="mb-3 space-y-1 rounded-xl border border-metro-border bg-metro-surface px-3 py-2 text-xs">
                <div className="flex items-start gap-2"><dt className="w-10 shrink-0 font-bold text-metro-text">Para</dt><dd className="min-w-0 break-all text-metro-muted">{recipientGroups.to.map((recipient) => recipient.email).join('; ') || 'Sin destinatarios'}</dd></div>
                <div className="flex items-start gap-2"><dt className="w-10 shrink-0 font-bold text-metro-text">CC</dt><dd className="min-w-0 break-all text-metro-muted">{recipientGroups.cc.map((recipient) => recipient.email).join('; ') || 'Sin copia'}</dd></div>
              </dl>
              {hasEditedPreview && <p className="mb-3 text-xs text-amber-200">Has editado el cuerpo del correo manualmente. Los cambios en los datos del servicio no regeneran ese texto; revisa el contenido o regenera la vista previa.</p>}
              {draftUnavailableReason && (
                <p className="mb-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200">
                  No disponible: {draftUnavailableReason}.
                </p>
              )}

              <div
                ref={previewRef}
                aria-label="Editor del cuerpo del correo"
                className="min-h-[320px] rounded-xl border border-metro-border bg-metro-surface p-4 text-sm leading-relaxed text-metro-text outline-none focus:border-metro-red [&_p]:mb-3 [&_p]:leading-relaxed [&_strong]:font-bold xl:max-h-[760px] xl:overflow-auto"
                contentEditable
                onInput={updatePreviewHtml}
                role="textbox"
                suppressContentEditableWarning
                style={{ whiteSpace: 'pre-wrap' }}
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          </aside>
        </div>
      </div>
    </section>
  );

}

function RecipientTable({
  items,
  title,
  onEdit,
  onDelete,
}: {
  items: EspecialRecipient[];
  title: string;
  onEdit: (recipient: EspecialRecipient) => void;
  onDelete: (recipientId: string) => void;
}) {
  return (
    <div className="rounded-xl border border-metro-border/80 bg-metro-surface/45 p-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-metro-text">{title}</h4>
          <p className="text-[11px] text-metro-muted">{items.length} destinatarios</p>
        </div>
        <ExportPrintButtons
          payload={{
            title: `Especiales - ${title}`,
            filename: `especiales-${title}`,
            columns: recipientExportColumns,
            rows: items,
            filterLabel: `Tipo: ${title}`,
          }}
          size="sm"
        />
      </div>
      <div className="overflow-hidden rounded-xl border border-metro-border/80">
        <div className="max-h-[188px] overflow-auto">
          <CompactTable>
            <CompactTableHead>
              <tr>
                <th className="px-3 py-2">Nombre</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2 text-right">Acciones</th>
              </tr>
            </CompactTableHead>
            <CompactTableBody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="truncate px-3 py-2 text-metro-text">{item.name}</td>
                  <td className="truncate px-3 py-2 text-metro-muted">{item.email}</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      <ActionButton size="sm" variant="edit" title={`Editar destinatario ${item.name}`} onClick={() => onEdit(item)} iconOnly />
                      <ActionButton size="sm" variant="delete" title={`Eliminar destinatario ${item.name}`} onClick={() => onDelete(item.id)} iconOnly />
                    </div>
                  </td>
                </tr>
              ))}
              {items.length === 0 && <CompactTableEmpty colSpan={3} message="Sin destinatarios." />}
            </CompactTableBody>
          </CompactTable>
        </div>
      </div>
    </div>
  );
}
