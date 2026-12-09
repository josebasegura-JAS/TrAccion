import { ActionButton } from '../../../components/ui/ActionButton';
import type { Acta } from '../domain/acta';

export function LinkedSessionActas({ actas, sourceSessionId, historicalLoaded, onOpen, onReload }: {
  actas: readonly Acta[];
  sourceSessionId: string;
  historicalLoaded: boolean;
  onOpen: (acta: Acta) => void;
  onReload: () => void;
}) {
  const linked = actas.filter((acta) => acta.sourceSessionId === sourceSessionId);
  return (
    <section aria-label="Actas vinculadas a la sesión" className="space-y-2 rounded-xl border border-metro-border bg-metro-panel p-3">
      <h2 className="text-sm font-bold text-metro-text">Actas vinculadas a la sesión de origen</h2>
      {!historicalLoaded && <p className="text-xs text-metro-muted" role="status">Comprobando también el histórico. Si no se completa la consulta, reintenta.</p>}
      {historicalLoaded && !linked.length && <p className="text-xs text-metro-muted">No consta un acta vinculada a esta sesión. Las actas independientes siguen disponibles en el módulo.</p>}
      {linked.map((acta) => (
        <div key={acta.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-metro-border p-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-metro-text">{acta.titulo}</p>
            <p className="text-xs text-metro-muted">{acta.tipo} · {acta.fechaSesion} · {acta.estado}</p>
          </div>
          <ActionButton size="sm" variant="secondary" onClick={() => onOpen(acta)}>Abrir acta</ActionButton>
        </div>
      ))}
      {!historicalLoaded && <ActionButton size="sm" variant="secondary" onClick={onReload}>Reintentar consulta</ActionButton>}
    </section>
  );
}
