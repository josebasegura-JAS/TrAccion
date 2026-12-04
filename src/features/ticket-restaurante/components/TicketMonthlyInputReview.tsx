import { ActionButton } from '../../../components/ui/ActionButton';
import { addMonths } from '../domain/ticketDates';
import { formatManutencionMonth } from './ticketRestaurantePageHelpers';

type Period = { year: number; month: number };
export type TicketReviewKind = 'absencesReviewed' | 'manutencionesReviewed' | 'manualDebtsReviewed';

const REVIEW_LABELS: Record<TicketReviewKind, { title: string; check: string; next: string }> = {
  absencesReviewed: { title: 'ausencias', check: 'Marcar ausencias como revisadas', next: 'Continuar a manutenciones' },
  manutencionesReviewed: { title: 'manutenciones', check: 'Marcar manutenciones como revisadas', next: 'Continuar a deudas y ajustes' },
  manualDebtsReviewed: { title: 'deudas y ajustes', check: 'Marcar deudas y ajustes como revisados', next: 'Continuar al pedido' },
};

export function TicketMonthlyInputReview({
  kind,
  orderPeriod,
  visiblePeriod,
  reviewed,
  busy = false,
  pendingInput = false,
  onAlign,
  onReviewChange,
  onNext,
  onDiscardPreview,
}: {
  kind: TicketReviewKind;
  orderPeriod: Period;
  visiblePeriod: Period;
  reviewed: boolean;
  busy?: boolean;
  pendingInput?: boolean;
  onAlign: () => void;
  onReviewChange: (kind: TicketReviewKind, checked: boolean) => void;
  onNext: () => void;
  onDiscardPreview?: () => void;
}) {
  const labels = REVIEW_LABELS[kind];
  const expected = kind === 'absencesReviewed' ? addMonths(orderPeriod.year, orderPeriod.month, -1) : orderPeriod;
  const aligned = visiblePeriod.year === expected.year && visiblePeriod.month === expected.month;
  const expectedLabel = formatManutencionMonth(expected.year, expected.month);

  return (
    <section aria-label={`Revisión de ${labels.title}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-metro-border bg-metro-panel p-3">
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-sm font-bold text-metro-text">Pedido de {formatManutencionMonth(orderPeriod.year, orderPeriod.month)}</h2>
        <p className="text-xs text-metro-secondary">Periodo de revisión: {expectedLabel}</p>
        {!aligned && (
          <p className="text-xs text-amber-300">Estás consultando {formatManutencionMonth(visiblePeriod.year, visiblePeriod.month)}. Vuelve al periodo de revisión para confirmar este control.</p>
        )}
        {pendingInput && <p className="text-xs text-amber-300">Resuelve la importación o el borrador pendiente antes de marcar la revisión.</p>}
        {aligned && !pendingInput && <p className="text-xs text-metro-muted">{reviewed ? 'Revisión completada.' : 'Comprueba los registros, incluso si no hay ninguno, y confirma la revisión.'}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onDiscardPreview && <ActionButton onClick={onDiscardPreview} variant="secondary" size="sm">Descartar borrador</ActionButton>}
        {!aligned ? (
          <ActionButton onClick={onAlign} variant="secondary" size="sm" disabled={pendingInput}>Volver al periodo de revisión</ActionButton>
        ) : (
          <label className="inline-flex items-center gap-2 rounded-lg border border-metro-border px-3 py-2 text-xs font-semibold text-metro-text">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-500"
              checked={reviewed}
              disabled={busy || (!reviewed && pendingInput)}
              onChange={(event) => onReviewChange(kind, event.target.checked)}
            />
            {labels.check}
          </label>
        )}
        <ActionButton onClick={onNext} variant="secondary" size="sm">{labels.next}</ActionButton>
      </div>
    </section>
  );
}
