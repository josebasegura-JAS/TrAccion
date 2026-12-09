import { getTeletrabajoModalidad, type TeletrabajoModalidadEvaluada } from '../domain/modalidadTramitacion';
import type { TeletrabajoSolicitud } from '../domain/solicitud';

const MODALIDADES = [
  ['extraordinaria', 'Extraordinarias'],
  ['ordinaria', 'Campaña ordinaria'],
  ['sin_clasificar', 'Sin clasificar'],
] as const;

export function TeletrabajoModalidadSelector({ modalidad, rows, periodo, onChange }: {
  modalidad: TeletrabajoModalidadEvaluada;
  rows: readonly TeletrabajoSolicitud[];
  periodo: string;
  onChange: (value: TeletrabajoModalidadEvaluada) => void;
}) {
  const counts = { ordinaria: 0, extraordinaria: 0, sin_clasificar: 0 };
  for (const row of rows) {
    if (!row.deletedAt && row.periodo === periodo) counts[getTeletrabajoModalidad(row)] += 1;
  }
  return (
    <section className="flex flex-wrap items-center gap-2 rounded-xl border border-metro-border bg-metro-panel p-2">
      <span className="px-2 text-xs font-bold text-metro-muted">Periodo {periodo || 'sin seleccionar'}</span>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Modalidad de tramitación">
        {MODALIDADES.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={modalidad === value}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-metro-red ${modalidad === value ? 'border-sky-400/60 bg-sky-400/15 text-metro-text' : 'border-metro-border text-metro-muted hover:text-metro-text'}`}
            onClick={() => onChange(value)}>
            {label} ({counts[value]})
          </button>
        ))}
      </div>
    </section>
  );
}
