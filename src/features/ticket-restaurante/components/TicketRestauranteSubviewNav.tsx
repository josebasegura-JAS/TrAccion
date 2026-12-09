import { Euro, Settings } from 'lucide-react';
import { ActionButton } from '../../../components/ui/ActionButton';

export type TicketRestauranteSubview =
  | 'calendarios'
  | 'personas'
  | 'computoMensual'
  | 'computoCotizacion'
  | 'ausencias'
  | 'manutenciones'
  | 'deudaManual'
  | 'balanceAnual'
  | 'tiposAusencia';

type SectionId = 'monthly' | 'history' | 'configuration';
type Subview = TicketRestauranteSubview | null;
type SubviewItem = { id: Subview; label: string };
type Section = { id: SectionId; label: string; defaultView: Subview; items: readonly SubviewItem[] };

const SECTIONS: readonly Section[] = [
  {
    id: 'monthly',
    label: 'Gestión mensual',
    defaultView: null,
    items: [
      { id: null, label: 'Resumen mensual' },
      { id: 'computoMensual', label: 'Pedido mensual' },
      { id: 'ausencias', label: 'Ausencias' },
      { id: 'manutenciones', label: 'Manutenciones' },
      { id: 'deudaManual', label: 'Deudas y ajustes' },
    ],
  },
  {
    id: 'history',
    label: 'Consultas e histórico',
    defaultView: 'computoCotizacion',
    items: [
      { id: 'computoCotizacion', label: 'Cotización' },
      { id: 'balanceAnual', label: 'Balance anual' },
    ],
  },
  {
    id: 'configuration',
    label: 'Configuración',
    defaultView: 'personas',
    items: [
      { id: 'personas', label: 'Personas' },
      { id: 'calendarios', label: 'Calendarios' },
      { id: 'tiposAusencia', label: 'Reglas de ausencias' },
    ],
  },
];

export function TicketRestauranteSubviewNav({
  activeSubview,
  onChange,
  onOpenPrice,
  onOpenRules,
}: {
  activeSubview: Subview;
  onChange: (subview: Subview) => void;
  onOpenPrice: () => void;
  onOpenRules: () => void;
}) {
  const section = SECTIONS.find((item) => item.items.some((view) => view.id === activeSubview)) ?? SECTIONS[0];

  return (
    <nav
      aria-label="Secciones de Ticket Restaurante"
      className="space-y-2 rounded-xl border border-metro-border bg-metro-panel/70 p-2"
    >
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Áreas de trabajo">
        {SECTIONS.map((item) => (
          <button
            aria-pressed={section.id === item.id}
            className={`min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-metro-red ${
              section.id === item.id
                ? 'border-metro-red bg-metro-red text-white'
                : 'border-metro-border bg-metro-surface text-metro-text hover:border-metro-red'
            }`}
            key={item.id}
            onClick={() => onChange(item.id === section.id && item.id !== 'monthly' ? activeSubview : item.defaultView)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>
      {activeSubview !== null && (
        <div className="flex flex-wrap items-center gap-2 border-t border-metro-border/70 pt-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" role="group" aria-label={section.label}>
            {section.items.map((item) => (
              <button
                aria-current={activeSubview === item.id ? 'page' : undefined}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-metro-red ${
                  activeSubview === item.id
                    ? 'border-metro-red/60 bg-metro-red/10 text-metro-text'
                    : 'border-metro-border bg-metro-surface text-metro-muted hover:border-metro-red hover:text-metro-text'
                }`}
                key={item.id ?? 'summary'}
                onClick={() => onChange(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
          {section.id === 'configuration' && (
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <ActionButton icon={Euro} onClick={onOpenPrice} variant="secondary">Precio del ticket</ActionButton>
              <ActionButton icon={Settings} onClick={onOpenRules} variant="secondary">Reglas de cálculo</ActionButton>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
