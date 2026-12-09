import { useEffect, useMemo, useRef, useState } from 'react';
import { useDatabaseStatus } from '../services/databaseStatus';
import { useDatabaseConnectivityState } from '../services/databaseConnectivityState';
import { useEditingAvailability } from '../services/editingAvailability';
import { useExternalDataSyncStatus } from '../services/externalDataSync';
import {
  readHydrationMetadata,
  readStorageItem,
  writeStorageItem,
} from '../services/persistence';
import { Database, Home, Pin, PinOff, Settings, X } from 'lucide-react';
import { getGroupForView, navigationGroups, type AppView, type NavigationGroupId } from '../navigation/navigation';

const traccionLogoSrc = '../assets/logo/traccion-logo.png';
const SIDEBAR_PINNED_KEY = 'traccion.sidebar.pinned';
const SIDEBAR_ACTIVE_GROUP_KEY = 'traccion.sidebar.activeGroup';
const SIDEBAR_PIN_MIN_WIDTH = 1500;

const isNavigationGroupId = (value: string | null): value is NavigationGroupId =>
  navigationGroups.some((group) => group.id === value);

type DatabaseIndicatorViewModel = {
  label: string;
  statusText: string;
  routeText: string;
  lastSyncText: string;
  syncStatusText: string;
  dotClassName: string;
  textClassName: string;
  requiresAttention: boolean;
};

const formatDatabaseTimestamp = (timestamp: string | null | undefined) => {
  if (!timestamp) {
    return 'Sin sincronización/hidratación registrada';
  }

  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : date.toLocaleString();
};

const buildDatabaseIndicatorViewModel = (
  databaseStatus: TraccionDatabaseStatus | null,
  syncStatusText: string,
): DatabaseIndicatorViewModel => {
  const hydrationMetadata = typeof window === 'undefined' ? null : readHydrationMetadata();
  const routeText = databaseStatus?.path ?? hydrationMetadata?.sqlitePath ?? 'ruta de base de datos no confirmada';
  const lastSyncText = formatDatabaseTimestamp(hydrationMetadata?.lastUpdatedAt);

  if (!databaseStatus) {
    return { label: 'Base de datos no disponible', statusText: 'edición bloqueada', routeText, lastSyncText, syncStatusText, dotClassName: 'bg-amber-400 ring-amber-300/25', textClassName: 'text-amber-100', requiresAttention: true };
  }
  if (databaseStatus.phase === 'locked') {
    return { label: 'Base de datos ocupada', statusText: databaseStatus.message ?? 'base bloqueada', routeText, lastSyncText, syncStatusText, dotClassName: 'bg-amber-400 ring-amber-300/25', textClassName: 'text-slate-200', requiresAttention: true };
  }
  if (databaseStatus.phase === 'error') {
    return { label: 'Error', statusText: databaseStatus.message ?? 'error o ruta no accesible', routeText, lastSyncText, syncStatusText, dotClassName: 'bg-red-500 ring-red-300/25', textClassName: 'text-red-100', requiresAttention: true };
  }
  if (databaseStatus.ready && databaseStatus.isDefaultPath === false) {
    return { label: 'Base de datos activa', statusText: 'Base de datos activa en ruta compartida', routeText, lastSyncText, syncStatusText, dotClassName: 'bg-emerald-400 ring-emerald-300/25', textClassName: 'text-emerald-100', requiresAttention: false };
  }
  if (databaseStatus.ready) {
    return { label: 'Revisar', statusText: 'ruta local no permitida; configura la base compartida', routeText, lastSyncText, syncStatusText, dotClassName: 'bg-amber-400 ring-amber-300/25', textClassName: 'text-amber-100', requiresAttention: true };
  }
  if (databaseStatus.phase === 'fallback') {
    return { label: 'Base de datos no disponible', statusText: databaseStatus.message ?? 'edición bloqueada', routeText, lastSyncText, syncStatusText, dotClassName: 'bg-red-500 ring-red-300/25', textClassName: 'text-amber-100', requiresAttention: true };
  }
  return { label: 'Revisar', statusText: databaseStatus.message ?? 'ruta no accesible', routeText, lastSyncText, syncStatusText, dotClassName: 'bg-red-500 ring-red-300/25', textClassName: 'text-red-100', requiresAttention: true };
};

const isSidebarPinAllowed = () =>
  typeof window !== 'undefined' && window.innerWidth >= SIDEBAR_PIN_MIN_WIDTH;

const readStoredPinnedPreference = () => {
  if (typeof window === 'undefined') return false;
  return isSidebarPinAllowed() && readStorageItem(SIDEBAR_PINNED_KEY) === 'true';
};

const readStoredActiveGroup = (activeView: AppView) => {
  if (typeof window === 'undefined') return getGroupForView(activeView) ?? 'personas';
  const storedGroup = readStorageItem(SIDEBAR_ACTIVE_GROUP_KEY);
  return isNavigationGroupId(storedGroup) ? storedGroup : (getGroupForView(activeView) ?? 'personas');
};

export function Sidebar({
  activeView,
  onViewChange,
}: {
  activeView: AppView;
  onViewChange: (view: AppView) => void;
}) {
  const [isPinned, setIsPinned] = useState(readStoredPinnedPreference);
  const [isPinAllowed, setIsPinAllowed] = useState(isSidebarPinAllowed);
  const [activeGroupId, setActiveGroupId] = useState(() => readStoredActiveGroup(activeView));
  const [isPanelOpen, setIsPanelOpen] = useState(() => readStoredPinnedPreference());

  const groupButtonsRef = useRef<Partial<Record<NavigationGroupId, HTMLButtonElement | null>>>({});
  const activeViewGroupId = getGroupForView(activeView);
  const activeGroup = useMemo(
    () => navigationGroups.find((group) => group.id === activeGroupId) ?? navigationGroups[0],
    [activeGroupId],
  );
  const shouldShowPanel = isPanelOpen || isPinned;
  const databaseStatus = useDatabaseStatus();
  const externalDataSyncStatus = useExternalDataSyncStatus();
  const connectivity = useDatabaseConnectivityState();
  const editingAvailability = useEditingAvailability();
  const syncStatusText = `${externalDataSyncStatus.message} Última comprobación: ${formatDatabaseTimestamp(
    externalDataSyncStatus.lastCheckedAt,
  )}. Últimos cambios aplicados: ${formatDatabaseTimestamp(externalDataSyncStatus.lastAppliedAt)}.`;
  const rawDatabaseIndicator = buildDatabaseIndicatorViewModel(databaseStatus, syncStatusText);
  const recovering = editingAvailability.connectivityBlocked || connectivity.phase === 'reconnecting' || connectivity.phase === 'syncing';
  const databaseIndicator = recovering
    ? {
      ...rawDatabaseIndicator,
      label: 'Recuperando conexión',
      statusText: editingAvailability.reason || connectivity.message || 'Reconectando con la base compartida',
      dotClassName: 'bg-amber-400 ring-amber-300/25',
      textClassName: 'text-amber-100',
      requiresAttention: true,
    }
    : rawDatabaseIndicator;
  const databaseIndicatorTooltip = `Base de datos: ${databaseIndicator.label}\nEstado: ${databaseIndicator.statusText}\nRuta: ${databaseIndicator.routeText}\nÚltima sincronización/hidratación: ${databaseIndicator.lastSyncText}\n${databaseIndicator.syncStatusText}`;

  useEffect(() => { writeStorageItem(SIDEBAR_PINNED_KEY, String(isPinned)); }, [isPinned]);
  useEffect(() => { writeStorageItem(SIDEBAR_ACTIVE_GROUP_KEY, activeGroupId); }, [activeGroupId]);
  useEffect(() => { if (activeViewGroupId) setActiveGroupId(activeViewGroupId); }, [activeViewGroupId]);
  useEffect(() => {
    const handleResize = () => {
      const pinAllowed = isSidebarPinAllowed();
      setIsPinAllowed(pinAllowed);
      if (!pinAllowed) {
        setIsPinned(false);
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleLogoSelect = () => {
    if (!isPinned) setIsPanelOpen(false);
    onViewChange('dashboard');
  };
  const handleHomeSelect = () => { onViewChange('dashboard'); if (!isPinned) setIsPanelOpen(false); };
  const handleGroupSelect = (groupId: NavigationGroupId) => { setActiveGroupId(groupId); setIsPanelOpen(true); };
  const closePanel = () => {
    setIsPinned(false);
    setIsPanelOpen(false);
    groupButtonsRef.current[activeGroupId]?.focus();
  };
  const handleSettingsSelect = () => { onViewChange('ajustes'); if (!isPinned) setIsPanelOpen(false); };
  const handleDatabaseIndicatorSelect = () => {
    if (typeof window !== 'undefined') window.location.hash = 'base-de-datos';
    onViewChange('ajustes');
  };
  const handleViewSelect = (view: AppView) => { onViewChange(view); if (!isPinned) setIsPanelOpen(false); };
  const handlePinToggle = () => {
    if (!isPinAllowed) return;
    setIsPinned((currentPinnedState) => {
      const nextPinnedState = !currentPinnedState;
      setIsPanelOpen(nextPinnedState || isPanelOpen);
      return nextPinnedState;
    });
  };

  return (
    <aside className={`relative z-30 h-screen shrink-0 transition-[width] duration-300 ease-out motion-reduce:transition-none ${shouldShowPanel && isPinned ? 'w-[22rem]' : 'w-[4.5rem]'}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && shouldShowPanel && !isPinned) {
          event.preventDefault();
          event.stopPropagation();
          closePanel();
        }
      }}>
      <div className="fixed inset-y-0 left-0 z-40 flex w-[4.5rem] flex-col border-r border-white/10 bg-gradient-to-b from-metro-navy via-metro-topbar to-[#08111F] text-white shadow-2xl shadow-slate-950/40">
        <div className="flex h-16 shrink-0 items-center justify-center border-b border-white/10 px-2">
          <button aria-label="TrAcción — volver al panel principal" className="rounded-xl p-1 transition hover:bg-white/[0.06] focus:outline-none focus:ring-2 focus:ring-metro-red/60" data-tip="Ir a Inicio" onClick={handleLogoSelect} type="button">
            <img alt="TrAcción" className="h-11 w-11 object-contain" src={traccionLogoSrc} />
          </button>
        </div>
        <nav aria-label="Grupos principales" className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto overflow-x-hidden px-2 py-4">
          <div className="flex shrink-0 flex-col items-center gap-2">
            <button aria-current={activeView === 'dashboard' ? 'page' : undefined} aria-label="Inicio" className={`relative flex h-12 w-12 items-center justify-center rounded-xl border border-transparent transition ${activeView === 'dashboard' ? 'border-white/10 bg-white/10 text-white shadow-lg shadow-slate-950/25' : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'}`} data-tip={!shouldShowPanel ? 'Inicio' : undefined} onClick={handleHomeSelect} type="button">
              {activeView === 'dashboard' && <span className="absolute left-[-0.5rem] h-7 w-1 rounded-r-full bg-metro-red" />}
              <Home className={activeView === 'dashboard' ? 'text-red-200' : undefined} size={21} strokeWidth={2.1} />
            </button>
            {navigationGroups.map((group) => {
              const Icon = group.icon;
              const isActiveGroup = group.id === activeGroupId;
              const containsActiveView = group.id === activeViewGroupId;
              return (
                <button aria-label={group.label} aria-expanded={shouldShowPanel && isActiveGroup} aria-controls={shouldShowPanel && isActiveGroup ? "sidebar-group-panel" : undefined} ref={(node) => { groupButtonsRef.current[group.id] = node; }} className={`relative flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-transparent transition ${isActiveGroup || containsActiveView ? 'border-white/10 bg-white/10 text-white shadow-lg shadow-slate-950/25' : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'}`} key={group.id} data-tip={!shouldShowPanel ? group.label : undefined} onClick={() => handleGroupSelect(group.id)} type="button">
                  {(isActiveGroup || containsActiveView) && <span className="absolute left-[-0.5rem] h-7 w-1 rounded-r-full bg-metro-red" />}
                  <Icon className={containsActiveView ? 'text-red-200' : undefined} size={21} strokeWidth={2.1} />
                  <span aria-hidden="true" className="text-[9px] leading-tight">{group.id === 'operativa' ? 'Operativa' : group.id === 'personas' ? 'Personas' : 'Utilidades'}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-auto flex shrink-0 flex-col items-center gap-2 border-t border-white/10 pt-3">
            <button
              aria-label={`Estado de base de datos: ${databaseIndicator.label}. ${databaseIndicator.statusText}`}
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 bg-white/[0.035] transition hover:bg-white/[0.07] focus:outline-none focus:ring-2 focus:ring-sky-400/50"
              data-tip={databaseIndicatorTooltip}
              onClick={handleDatabaseIndicatorSelect}
              type="button"
            >
              <span aria-hidden="true" className={`flex h-7 w-7 items-center justify-center rounded-full ring-2 ring-white/10 ${databaseIndicator.dotClassName}`}>
                <Database className="h-4 w-4 text-slate-950/85" strokeWidth={2.5} />
              </span>
            </button>
            <button aria-current={activeView === 'ajustes' ? 'page' : undefined} aria-label="Ajustes" className={`relative flex h-12 w-12 items-center justify-center rounded-xl border border-transparent transition ${activeView === 'ajustes' ? 'border-white/10 bg-white/10 text-white shadow-lg shadow-slate-950/25' : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'}`} data-tip={!shouldShowPanel ? 'Ajustes' : undefined} onClick={handleSettingsSelect} type="button">
              {activeView === 'ajustes' && <span className="absolute left-[-0.5rem] h-7 w-1 rounded-r-full bg-metro-red" />}
              <Settings className={activeView === 'ajustes' ? 'text-red-200' : undefined} size={21} strokeWidth={2.1} />
            </button>
          </div>
        </nav>
      </div>

      {shouldShowPanel && (
        <div id="sidebar-group-panel" className="fixed inset-y-0 left-[4.5rem] z-30 flex w-[17.5rem] max-w-[calc(100vw-4.5rem)] flex-col overflow-y-auto border-r border-slate-700/80 bg-gradient-to-b from-[#0f172a] via-[#101b30] to-[#0b1425] text-white shadow-2xl shadow-slate-950/45 backdrop-blur-xl transition-transform duration-300 ease-out">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-4">
            <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-metro-red">TrAcción</p><h2 className="truncate text-base font-semibold text-metro-text">{activeGroup.label}</h2></div>
            <div className="flex items-center gap-1">
              <button aria-label={isPinAllowed ? (isPinned ? 'Desfijar panel' : 'Fijar panel') : 'Fijar panel no disponible en este ancho'} className={`rounded-full border p-2 transition ${!isPinAllowed ? 'cursor-not-allowed border-white/5 bg-white/[0.02] text-slate-600' : isPinned ? 'border-red-400/30 bg-red-500/10 text-red-100 hover:bg-red-500/15' : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white'}`} data-tip={isPinAllowed ? (isPinned ? 'Desfijar panel' : 'Fijar panel') : 'Disponible desde 1500 px de ancho'} disabled={!isPinAllowed} onClick={handlePinToggle} type="button">{isPinned ? <Pin size={15} /> : <PinOff size={15} />}</button>
              <button aria-label="Cerrar panel" className="rounded-full border border-white/10 bg-white/[0.04] p-2 text-slate-300 transition hover:bg-white/[0.08] hover:text-white" data-tip="Cerrar panel" onClick={closePanel} type="button"><X size={15} /></button>
            </div>
          </div>
          <div className="border-b border-white/10 px-4 py-4"><p className="text-sm leading-5 text-slate-300">{activeGroup.description}</p></div>
          <nav aria-label={`Opciones de ${activeGroup.label}`} className="flex-1 shrink-0 space-y-1 px-3 py-4">
            {activeGroup.items.map((item) => {
              const Icon = item.icon;
              const isActiveItem = item.view === activeView;
              return (
                <button aria-current={isActiveItem ? 'page' : undefined} className={`relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${isActiveItem ? 'bg-white/10 text-metro-text shadow-sm shadow-slate-950/20' : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'} ${item.disabled ? 'cursor-not-allowed opacity-45 hover:bg-transparent hover:text-slate-300' : ''}`} disabled={item.disabled} key={item.label} data-tip={item.disabled ? 'Módulo no disponible en este paquete' : undefined} onClick={() => item.view && handleViewSelect(item.view)} type="button">
                  {isActiveItem && <span className="absolute left-0 h-6 w-0.5 rounded-r-full bg-metro-red" />}
                  <Icon size={18} /><span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="shrink-0 border-t border-white/10 px-4 py-3 text-xs leading-5 text-slate-500">
            <button
              aria-label={`Estado de base de datos: ${databaseIndicator.label}. ${databaseIndicator.statusText}`}
              className="mb-3 flex w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 transition hover:bg-white/[0.07] focus:outline-none focus:ring-2 focus:ring-sky-400/50"
              data-tip={databaseIndicatorTooltip}
              onClick={handleDatabaseIndicatorSelect}
              type="button"
            >
              <span aria-hidden="true" className={`flex h-7 w-7 items-center justify-center rounded-full ring-2 ring-white/10 ${databaseIndicator.dotClassName}`}>
                <Database className="h-4 w-4 text-slate-950/85" strokeWidth={2.5} />
              </span>
            </button>
            {isPinAllowed
              ? isPinned
                ? 'Panel fijado: el área principal reserva espacio en escritorio.'
                : 'Panel temporal: se oculta al abrir un módulo.'
              : 'Panel temporal: el fijado se habilita a partir de 1500 px de ancho.'}
          </div>
        </div>
      )}
    </aside>
  );
}
