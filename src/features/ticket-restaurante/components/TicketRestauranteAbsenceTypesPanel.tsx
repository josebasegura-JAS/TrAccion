import { useMemo, useState } from 'react';
import { ActionButton } from '../../../components/ui/ActionButton';
import type { TicketRestaurantAbsence, TicketRestaurantConfig } from '../domain/ticketRestaurante';
import type { TicketAbsenceTypeRule } from '../domain/ticketRestauranteTypes';
import { normalizeAbsenceMotive } from '../domain/absenceTypeRules';

export function TicketRestauranteAbsenceTypesPanel({
  absences,
  config,
  pendingMotives = [],
  onCancelImport,
  onSave,
}: {
  absences: TicketRestaurantAbsence[];
  config: TicketRestaurantConfig;
  pendingMotives?: string[];
  onCancelImport?: () => void;
  onSave: (rules: TicketAbsenceTypeRule[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [newMotive, setNewMotive] = useState('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const configured = useMemo(() => new Map(
    (config.absenceTypeRules ?? []).map((rule) => [normalizeAbsenceMotive(rule.motivo), rule.descuentaTicket]),
  ), [config.absenceTypeRules]);
  const counts = useMemo(() => {
    const values = new Map<string, number>();
    absences.filter((row) => !row.deletedAt).forEach((row) => {
      const motive = normalizeAbsenceMotive(row.motivo);
      if (motive) values.set(motive, (values.get(motive) ?? 0) + 1);
    });
    return values;
  }, [absences]);
  const motives = [...new Set([...configured.keys(), ...counts.keys(), ...pendingMotives, ...added])]
    .filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const valueFor = (motive: string) => Object.prototype.hasOwnProperty.call(draft, motive)
    ? draft[motive] : configured.get(motive);
  const missing = pendingMotives.filter((motive) => typeof valueFor(motive) !== 'boolean');
  const missingAdded = added.filter((motive) => typeof valueFor(motive) !== 'boolean');
  const unresolvedCount = motives.filter((motive) => typeof valueFor(motive) !== 'boolean').length;
  const normalizedNew = normalizeAbsenceMotive(newMotive);
  const save = async () => {
    if (saving || missing.length || missingAdded.length) return;
    const rules = motives.flatMap((motivo) => {
      const descuentaTicket = valueFor(motivo);
      return typeof descuentaTicket === 'boolean' ? [{ motivo, descuentaTicket }] : [];
    });
    setSaving(true);
    try {
      await onSave(rules);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-metro-border bg-metro-panel p-4 shadow-card">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-metro-text">Reglas de ausencias</h3>
          <p className="mt-1 max-w-3xl text-xs text-metro-muted">
            Define qué motivos descuentan Ticket Restaurante en nuevas importaciones.
            Guardar no cambia las ausencias ya registradas ni sus excepciones individuales.
          </p>
        </div>
        <ActionButton disabled={saving || missing.length > 0 || missingAdded.length > 0} iconOnly={false} onClick={() => void save()} variant="save">
          {saving ? 'Guardando…' : pendingMotives.length ? 'Guardar y continuar importación' : 'Guardar reglas'}
        </ActionButton>
      </div>
      {pendingMotives.length > 0 ? (
        <div className="mb-3 rounded-lg border border-metro-border bg-metro-surface p-3 text-sm text-metro-text">
          <p>Importación pendiente. Configura los motivos nuevos: {pendingMotives.join(', ')}.</p>
          <p className="mb-2 text-xs text-metro-muted">Quedan {missing.length} por decidir.</p>
          <ActionButton disabled={saving} iconOnly={false} onClick={onCancelImport} variant="secondary">Cancelar importación</ActionButton>
        </div>
      ) : null}
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-metro-muted">
          Buscar motivo
          <input className="rounded-lg border border-metro-border bg-metro-surface px-3 py-2 text-sm text-metro-text" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-metro-muted">
          Nuevo código o motivo
          <input className="rounded-lg border border-metro-border bg-metro-surface px-3 py-2 text-sm text-metro-text" disabled={saving} value={newMotive} onChange={(event) => setNewMotive(event.target.value)} />
        </label>
        <ActionButton disabled={saving || !normalizedNew || motives.includes(normalizedNew)} iconOnly={false} variant="secondary" onClick={() => {
          setAdded((current) => [...current, normalizedNew]);
          setNewMotive('');
          setSearch('');
        }}>Añadir motivo</ActionButton>
        <span className="text-xs text-metro-muted">{unresolvedCount} pendiente(s) de configurar{missingAdded.length ? ' · Clasifica los códigos añadidos antes de guardar.' : ''}</span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-metro-border">
        <table className="w-full text-sm">
          <thead className="bg-metro-surface text-left text-xs text-metro-muted">
            <tr><th className="px-3 py-2">Motivo</th><th className="px-3 py-2">Descuenta ticket</th><th className="px-3 py-2">Registros importados</th></tr>
          </thead>
          <tbody className="divide-y divide-metro-border">
            {motives.filter((motivo) => motivo.includes(normalizeAbsenceMotive(search))).map((motivo) => {
              const value = valueFor(motivo);
              return <tr key={motivo} className="bg-metro-panel">
                <td className="px-3 py-2 font-bold text-metro-text">{motivo}</td>
                <td className="px-3 py-2">
                  <select aria-label={`Descuenta ticket: ${motivo}`} className="rounded-lg border border-metro-border bg-metro-surface px-2 py-1 text-sm text-metro-text" disabled={saving} value={typeof value === 'boolean' ? String(value) : ''} onChange={(event) => {
                    const next = event.target.value;
                    if (next !== '') setDraft((current) => ({ ...current, [motivo]: next === 'true' }));
                  }}>
                    <option value="" disabled>Pendiente de configurar</option>
                    <option value="true">Sí, descuenta</option>
                    <option value="false">No descuenta</option>
                  </select>
                </td>
                <td className="px-3 py-2 text-xs text-metro-muted">{counts.get(motivo) ?? 0}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-metro-muted">
        El calendario sigue determinando los días con derecho a ticket. Para corregir una ausencia ya guardada, edítala individualmente.
      </p>
    </section>
  );
}
