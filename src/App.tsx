import { ExcelBackupRetryBanner } from './components/ExcelBackupRetryBanner';
import { Component, lazy, Suspense, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, LockKeyhole, X } from 'lucide-react';
import { nextWriteError } from './services/persistenceNotificationPolicy';
import { AppUpdateChecker } from './components/AppUpdateChecker';
import { GlobalBusyIndicator } from './components/GlobalBusyIndicator';
import { BackgroundActivityIndicator } from './components/BackgroundActivityIndicator';
import { TooltipLayer } from './components/ui/TooltipLayer';
import { notificationLayout } from './components/ui/notificationStyles';
import { ToastProvider } from './components/ui/Toast';
import { Header } from './components/Header';
import { getNavigationReturnLabel, type AppNavigationBusTarget } from './services/appNavigationBus';
import { ActionButton } from './components/ui/ActionButton';
import { Sidebar } from './components/Sidebar';
import { resolveActiveViewForNavigation, resolveCommitteeOrganForNavigation, type AppView } from './navigation/navigation';
import { flushPendingModuleChangesBeforeNavigation, startExternalDataSyncPolling, stopExternalDataSyncPolling } from './services/externalDataSync';
import { setActiveSyncView } from './services/syncableStoreRegistry';
import { startDatabaseHealthMonitor, stopDatabaseHealthMonitor } from './services/databaseHealthMonitor';
import { useDatabaseStatus } from './services/databaseStatus';
import { useEditingAvailability } from './services/editingAvailability';
import { ConnectionRecoverySplash } from './components/ConnectionRecoverySplash';
import { SqliteBusyRestartBanner } from './components/SqliteBusyRestartBanner';
import { hasDirtyEditors, hasUnrecoverableDirtyEditors } from './services/dirtyEditors';
import { recordPerformanceMetric } from './services/performanceMetrics';
import { useAppDialog } from './hooks/useAppDialog';
import {
  bootstrapSqlitePersistence,
  isTemporarySqliteLockMessage,
  startDatabaseConnectivityIssueListener,
  stopDatabaseConnectivityIssueListener,
  subscribeToPersistenceFeedback,
  type PersistenceFeedback,
} from './services/persistence';

const DashboardCards = lazy(() => import('./components/DashboardCards').then((m) => ({ default: m.DashboardCards })));
const AjustesPage = lazy(() => import('./components/AjustesPage').then((m) => ({ default: m.AjustesPage })));
const ActasPage = lazy(() => import('./features/actas/components/ActasPage').then((m) => ({ default: m.ActasPage })));
const ComitePage = lazy(() => import('./features/comite/components/ComitePage').then((m) => ({ default: m.ComitePage })));
const CriteriosRrllPage = lazy(() => import('./features/criterios-rrll/components/CriteriosRrllPage').then((m) => ({ default: m.CriteriosRrllPage })));
const EspecialesPage = lazy(() => import('./features/especiales/components/EspecialesPage').then((m) => ({ default: m.EspecialesPage })));
const LicenciasSinSueldoPage = lazy(() => import('./features/licencias-sin-sueldo/components/LicenciasSinSueldoPage').then((m) => ({ default: m.LicenciasSinSueldoPage })));
const SorteosPage = lazy(() => import('./features/sorteos/components/SorteosPage').then((m) => ({ default: m.SorteosPage })));
const LoteriaPage = lazy(() => import('./features/loteria/components/LoteriaPage').then((m) => ({ default: m.LoteriaPage })));
const PresupuestosPage = lazy(() => import('./features/presupuestos/components/PresupuestosPage').then((m) => ({ default: m.PresupuestosPage })));
const PlantillaPage = lazy(() => import('./components/PlantillaPage').then((m) => ({ default: m.PlantillaPage })));
const TareasPage = lazy(() => import('./components/TareasPage').then((m) => ({ default: m.TareasPage })));
const CoordinacionPage = lazy(() => import('./features/coordinacion/components/CoordinacionPage').then((m) => ({ default: m.CoordinacionPage })));
const TeletrabajoPage = lazy(() => import('./components/TeletrabajoPage').then((m) => ({ default: m.TeletrabajoPage })));
const TicketRestaurantePage = lazy(() => import('./features/ticket-restaurante/components/TicketRestaurantePage').then((m) => ({ default: m.TicketRestaurantePage })));
const ActividadesExternasPage = lazy(() => import('./features/actividades-externas/components/ActividadesExternasPage').then((m) => ({ default: m.ActividadesExternasPage })));
const VinculogramaPage = lazy(() => import('./features/vinculograma/components/VinculogramaPage').then((m) => ({ default: m.VinculogramaPage })));
const AyudaEscolarPage = lazy(() => import('./features/ayuda-escolar/components/AyudaEscolarPage').then((m) => ({ default: m.AyudaEscolarPage })));

type NavigationTarget = AppNavigationBusTarget & { responsibleFilter?: string; nonce: number };
interface ModuleErrorBoundaryProps { activeView: AppView; children: ReactNode; }
interface ModuleErrorBoundaryState { error: Error | null; }

class ModuleErrorBoundary extends Component<ModuleErrorBoundaryProps, ModuleErrorBoundaryState> {
  state: ModuleErrorBoundaryState = { error: null };
  static getDerivedStateFromError(error: Error): ModuleErrorBoundaryState { return { error }; }
  componentDidCatch(error: Error, errorInfo: ErrorInfo): void { console.error('Error renderizando el módulo activo.', error, errorInfo); }
  componentDidUpdate(previousProps: ModuleErrorBoundaryProps): void {
    if (previousProps.activeView !== this.props.activeView && this.state.error) this.setState({ error: null });
  }
  handleReload = (): void => window.location.reload();
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="rounded-2xl border border-red-500/50 bg-red-950/30 p-5 text-red-100" role="alert">
        <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 shrink-0" size={22} aria-hidden="true" />
          <div className="space-y-2"><h2 className="text-base font-semibold">No se ha podido cargar este módulo</h2>
            <p className="text-sm text-red-100/85">La aplicación ha evitado quedarse en pantalla negra. Revisa la consola o el log de Electron para ver el error exacto.</p>
            <p className="rounded-lg bg-black/20 px-3 py-2 text-xs text-red-50/80">{this.state.error.message}</p>
            <button className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700" onClick={this.handleReload} type="button">Recargar aplicación</button>
          </div></div>
      </section>
    );
  }
}

const moduleLoadingLabels: Partial<Record<AppView, string>> = {
  plantilla: 'Cargando Plantilla...',
  'ayuda-escolar': 'Cargando Ayuda escolar...',
  tareas: 'Cargando Tareas...',
  coordinacion: 'Cargando Coordinación...',
  comite: 'Cargando Comité de Empresa...',
  actas: 'Cargando Actas...',
  paritaria: 'Cargando Comisión Paritaria...',
  'criterios-rrll': 'Cargando Criterios...',
  teletrabajo: 'Cargando Teletrabajo...',
  'ticket-restaurante': 'Cargando Ticket Restaurante...',
  presupuestos: 'Cargando Presupuestos...',
  'licencias-sin-sueldo': 'Cargando Licencias...',
  sorteos: 'Cargando Sorteos...',
  loteria: 'Cargando Lotería...',
  vinculograma: 'Cargando Vinculograma...',
  'actividades-externas': 'Cargando Actividades Externas...',
  especiales: 'Cargando Especiales...',
  ajustes: 'Cargando Ajustes...',
};

function PersistenceErrorBanner({ onGoToAjustes }: { onGoToAjustes: () => void }) {
  const [feedback, setFeedback] = useState<PersistenceFeedback | null>(null);
  const [dismissed, setDismissed] = useState<PersistenceFeedback | null>(null);
  useEffect(() => subscribeToPersistenceFeedback((nextFeedback) => {
    setFeedback((current) => nextWriteError(current, nextFeedback));
  }), []);
  if (!feedback) return null;
  const isLockIssue = isTemporarySqliteLockMessage(feedback.message || '');
  if (dismissed === feedback) return (
    <button type="button" className="text-xs text-metro-muted underline" onClick={() => setDismissed(null)}>Ver error de guardado pendiente</button>
  );
  return (
    <section className="persistence-error-banner" role="alert" aria-live="assertive"><AlertTriangle size={20} aria-hidden="true" />
      <div><strong>Error de guardado</strong><p>{feedback.message || 'No se han podido guardar los últimos cambios. Revisa la conexión o la persistencia antes de continuar editando.'}</p>
        {isLockIssue && <button className="persistence-error-banner__action" onClick={onGoToAjustes} type="button">Ver bloqueo en Ajustes</button>}
      </div>
      <button type="button" aria-label="Cerrar aviso de guardado" className={notificationLayout.dismiss} onClick={() => setDismissed(feedback)}><X size={16} aria-hidden="true" /></button>
    </section>
  );
}

function SqliteReadOnlyBanner({ onGoToAjustes }: { onGoToAjustes: () => void }) {
  const databaseStatus = useDatabaseStatus();
  const editingAvailability = useEditingAvailability();
  if (editingAvailability.allowed || editingAvailability.connectivityBlocked) return null;
  const detail = editingAvailability.reason || databaseStatus?.message || (databaseStatus ? 'La base de datos no está activa.' : 'Comprobando la conexión con la base de datos.');
  return (
    <section className="sqlite-readonly-banner" role="alert" aria-live="assertive"><LockKeyhole size={20} aria-hidden="true" />
      <div className="min-w-0 flex-1"><strong>Base compartida no disponible: edición bloqueada</strong><p>{detail} TrAcción no permite trabajar en local. No se guardará ninguna modificación hasta confirmar la conexión con la base compartida.</p></div>
      <button className="sqlite-readonly-banner__action" onClick={onGoToAjustes} type="button">Revisar en Ajustes</button>
    </section>
  );
}

function OperationalModuleGuard({ activeView, children }: { activeView: AppView; children: ReactNode }) {
  const editingAvailability = useEditingAvailability();
  const contentRef = useRef<HTMLDivElement>(null);
  const guardInteraction = !editingAvailability.allowed && activeView !== 'ajustes';
  useEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    if (guardInteraction) element.setAttribute('inert', ''); else element.removeAttribute('inert');
  }, [guardInteraction]);
  return <div ref={contentRef} aria-disabled={guardInteraction || undefined} className={guardInteraction ? 'sqlite-readonly-content' : undefined}>{children}</div>;
}

function ModuleLoading({ activeView }: { activeView: AppView }) {
  const title = moduleLoadingLabels[activeView] ?? 'Cargando módulo...';
  return (
    <section className="module-loading-skeleton" role="status" aria-live="polite" aria-label={title}>
      <div className="module-loading-skeleton__header"><div className="module-loading-skeleton__title" /><div className="module-loading-skeleton__actions"><span /><span /></div></div>
      <div className="module-loading-skeleton__filters"><span /><span /><span /></div>
      <div className="module-loading-skeleton__table" aria-hidden="true"><div className="module-loading-skeleton__table-head"><span /><span /><span /><span /></div>
        {Array.from({ length: 5 }).map((_, index) => <div className="module-loading-skeleton__table-row" key={index}><span /><span /><span /><span /></div>)}
      </div><span className="sr-only">{title}</span>
    </section>
  );
}

class AppShellErrorBoundary extends Component<{ children: ReactNode }, ModuleErrorBoundaryState> {
  state: ModuleErrorBoundaryState = { error: null };
  static getDerivedStateFromError(error: Error): ModuleErrorBoundaryState { return { error }; }
  componentDidCatch(error: Error, errorInfo: ErrorInfo): void { console.error('Error renderizando la aplicación.', error, errorInfo); }
  handleReset = (): void => window.location.reload();
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-metro-app p-6 text-metro-text"><section className="max-w-2xl rounded-2xl border border-red-500/50 bg-red-950/30 p-6 text-red-100 shadow-xl" role="alert">
        <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 shrink-0" size={24} aria-hidden="true" /><div className="space-y-3"><div><h1 className="text-lg font-semibold">No se ha podido mostrar TrAcción</h1><p className="mt-1 text-sm text-red-100/85">Se ha capturado un error de render para evitar la pantalla gris. Reinicia al inicio y revisa el log si persiste.</p></div><p className="rounded-lg bg-black/20 px-3 py-2 text-xs text-red-50/80">{this.state.error.message}</p><button className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700" onClick={this.handleReset} type="button">Reiniciar al inicio</button></div></div>
      </section></div>
    );
  }
}

export function App() {
  const { confirm, dialogNode } = useAppDialog();
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  useEffect(() => { setActiveSyncView(activeView); }, [activeView]);
  const navigationStartedAtRef = useRef<{ view: AppView; startedAt: number } | null>(null);
  const navigationInFlight = useRef(false);
  const activeViewRef = useRef<AppView>('dashboard');
  const pendingNavigationRef = useRef<{ view: AppView; target: NavigationTarget | null } | null>(null);
  const [openingView, setOpeningView] = useState<AppView | null>(null);
  const [navigationTarget, setNavigationTarget] = useState<NavigationTarget | null>(null);

  useEffect(() => {
    bootstrapSqlitePersistence();
    startDatabaseConnectivityIssueListener();
    const syncTimer = window.setTimeout(() => startExternalDataSyncPolling(), 1_500);
    const healthTimer = window.setTimeout(() => startDatabaseHealthMonitor(), 2_500);
    return () => {
      window.clearTimeout(syncTimer);
      window.clearTimeout(healthTimer);
      stopDatabaseHealthMonitor();
      stopExternalDataSyncPolling();
      stopDatabaseConnectivityIssueListener();
    };
  }, []);

  useEffect(() => {
    const appWindow = window as Window & {
      __traccionConfirmAppClose?: () => Promise<boolean>;
      __traccionCanAutoRestart?: () => boolean;
    };
    appWindow.__traccionCanAutoRestart = () => !hasDirtyEditors();
    appWindow.__traccionConfirmAppClose = async () => {
      if (!hasDirtyEditors()) return true;
      return confirm(
        'Hay cambios sin guardar en uno o varios formularios. Si sale ahora, esos cambios se perderán. ¿Desea cerrar TrAcción?',
        {
          title: 'Cambios sin guardar',
          confirmLabel: 'Salir de TrAcción',
          cancelLabel: 'Seguir editando',
          danger: true,
        },
      );
    };
    return () => {
      delete appWindow.__traccionConfirmAppClose;
      delete appWindow.__traccionCanAutoRestart;
    };
  }, [confirm]);

  const changeActiveView = async (view: AppView, target: NavigationTarget | null = null): Promise<void> => {
    if (navigationInFlight.current) {
      pendingNavigationRef.current = { view, target };
      return;
    }
    const previousView = activeViewRef.current;
    const nextView = resolveActiveViewForNavigation(view);
    if (nextView === previousView) { setNavigationTarget(target); return; }
    navigationInFlight.current = true;
    try {
      if (hasDirtyEditors()) {
        const discardsChanges = hasUnrecoverableDirtyEditors();
        const shouldLeave = await confirm(
          discardsChanges
            ? 'Hay cambios sin guardar que se perderán al cambiar de módulo. ¿Desea continuar?'
            : 'Hay cambios sin guardar en el formulario abierto. Si cambia de módulo ahora, el borrador se conservará para poder recuperarlo. ¿Desea continuar?',
          {
            title: 'Cambios sin guardar',
            confirmLabel: discardsChanges ? 'Salir sin guardar' : 'Cambiar de módulo',
            cancelLabel: 'Seguir editando',
            danger: discardsChanges,
          },
        );
        if (!shouldLeave) { pendingNavigationRef.current = null; return; }
      }
      setOpeningView(nextView);
      setActiveSyncView(nextView);
      try {
        await flushPendingModuleChangesBeforeNavigation(nextView);
      } catch (error) {
        pendingNavigationRef.current = null;
        setActiveSyncView(previousView);
        setOpeningView(null);
        console.warn('No se ha podido actualizar el módulo antes de abrirlo.', error);
        await confirm(
          'No se ha podido actualizar este módulo desde la base compartida. Se mantiene la pantalla anterior para evitar trabajar con datos desactualizados. Comprueba la conexión y vuelve a intentarlo.',
          { title: 'Actualización pendiente', confirmLabel: 'Entendido', cancelLabel: 'Cerrar' },
        );
        return;
      }
      navigationStartedAtRef.current = { view: nextView, startedAt: performance.now() };
      setNavigationTarget(target);
      activeViewRef.current = nextView;
      setActiveView(nextView);
    } finally {
      navigationInFlight.current = false;
      setOpeningView(null);
      const pending = pendingNavigationRef.current;
      pendingNavigationRef.current = null;
      if (pending) void changeActiveView(pending.view, pending.target);
    }
  };

  useEffect(() => {
    const pending = navigationStartedAtRef.current;
    if (!pending || pending.view !== activeView) return;
    let cancelled = false;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (cancelled) return;
        recordPerformanceMetric('navegacion', `Cambio de vista: ${activeView}`, performance.now() - pending.startedAt);
        if (navigationStartedAtRef.current === pending) navigationStartedAtRef.current = null;
      });
    });
    return () => { cancelled = true; };
  }, [activeView]);

  const handleDashboardOpenRecord = (target: AppNavigationBusTarget & { responsibleFilter?: string }) => {
    void changeActiveView(target.view, { ...target, nonce: Date.now() });
  };

  const returnTarget = navigationTarget?.returnTo;
  return (
    <ToastProvider>
    <ExcelBackupRetryBanner />
    <AppShellErrorBoundary>
      <TooltipLayer /><AppUpdateChecker />
      <div className="app-shell">
        <a href="#traccion-main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-20 focus:top-2 focus:z-[100] focus:rounded-lg focus:bg-metro-panel focus:px-4 focus:py-2 focus:text-metro-text">Ir al contenido principal</a>
        <Sidebar activeView={activeView} onViewChange={(view) => { void changeActiveView(view); }} />
        <div className="app-shell__main">
          <Header activeView={activeView} onViewChange={handleDashboardOpenRecord} />
          <main id="traccion-main-content" tabIndex={-1} className={`app-shell__content ${activeView === 'dashboard' ? 'app-shell__content--dashboard' : ''}`}>
            <div className={`app-module-stage ${activeView === 'dashboard' ? 'app-module-stage--dashboard' : ''}`}>
              <SqliteBusyRestartBanner />
              <SqliteReadOnlyBanner onGoToAjustes={() => void changeActiveView('ajustes')} />
              <PersistenceErrorBanner onGoToAjustes={() => void changeActiveView('ajustes')} />
              {openingView && <div role="status" aria-live="polite" className="sticky top-0 z-30 rounded-lg border border-sky-400/30 bg-slate-950/95 px-3 py-2 text-sm text-sky-100">Abriendo módulo… {moduleLoadingLabels[openingView]?.replace('Cargando ', '').replace('...', '') ?? 'Inicio'}</div>}
              <GlobalBusyIndicator />
              <BackgroundActivityIndicator />
              <ModuleErrorBoundary activeView={activeView}>
                <OperationalModuleGuard activeView={activeView}>
                  {returnTarget && !openingView && (
                    <nav aria-label="Retorno al origen" className="mb-2 flex items-center gap-2">
                      <ActionButton icon={ArrowLeft} iconOnly={false} size="sm" variant="secondary" onClick={() => handleDashboardOpenRecord(returnTarget)}>
                        {getNavigationReturnLabel(returnTarget)}
                      </ActionButton>
                    </nav>
                  )}
                  <Suspense fallback={<ModuleLoading activeView={activeView} />}>
                    {activeView === 'dashboard' && <DashboardCards onOpenRecord={handleDashboardOpenRecord} />}
                    {activeView === 'plantilla' && <PlantillaPage />}
                    {activeView === 'ayuda-escolar' && <AyudaEscolarPage />}
                    {activeView === 'tareas' && <TareasPage initialTaskId={navigationTarget?.view === 'tareas' ? navigationTarget.recordId : null} initialResponsibleFilter={navigationTarget?.view === 'tareas' ? navigationTarget.responsibleFilter : undefined} navigationNonce={navigationTarget?.view === 'tareas' ? navigationTarget.nonce : undefined} />}
                    {activeView === 'coordinacion' && <CoordinacionPage initialMeetingId={navigationTarget?.view === 'coordinacion' ? navigationTarget.recordId : null} initialPointId={navigationTarget?.view === 'coordinacion' ? navigationTarget.pointId : undefined} navigationNonce={navigationTarget?.view === 'coordinacion' ? navigationTarget.nonce : undefined} />}
                    {activeView === 'comite' && <ComitePage initialOrgan={navigationTarget ? resolveCommitteeOrganForNavigation(navigationTarget.view) : null} initialSessionId={navigationTarget && resolveCommitteeOrganForNavigation(navigationTarget.view) ? navigationTarget.recordId : null} navigationNonce={navigationTarget && resolveCommitteeOrganForNavigation(navigationTarget.view) ? navigationTarget.nonce : undefined} />}
                    {activeView === 'actas' && <ActasPage sourceSessionId={navigationTarget?.view === 'actas' ? navigationTarget.sourceSessionId : undefined} />}
                    {activeView === 'criterios-rrll' && <CriteriosRrllPage />}
                    {activeView === 'teletrabajo' && <TeletrabajoPage initialSolicitudId={navigationTarget?.view === 'teletrabajo' ? navigationTarget.recordId : null} navigationNonce={navigationTarget?.view === 'teletrabajo' ? navigationTarget.nonce : undefined} />}
                    {activeView === 'ticket-restaurante' && <TicketRestaurantePage initialAbsenceId={navigationTarget?.view === 'ticket-restaurante' ? navigationTarget.recordId : null} navigationNonce={navigationTarget?.view === 'ticket-restaurante' ? navigationTarget.nonce : undefined} />}
                    {activeView === 'licencias-sin-sueldo' && <LicenciasSinSueldoPage />}
                    {activeView === 'presupuestos' && <PresupuestosPage />}
                    {activeView === 'sorteos' && <SorteosPage />}
                    {activeView === 'loteria' && <LoteriaPage />}
                    {activeView === 'vinculograma' && <VinculogramaPage />}
                    {activeView === 'actividades-externas' && <ActividadesExternasPage />}
                    {activeView === 'especiales' && <EspecialesPage />}
                    {activeView === 'ajustes' && <AjustesPage />}
                  </Suspense>
                </OperationalModuleGuard>
              </ModuleErrorBoundary>
            </div>
          </main>
        </div>
      </div>
      {dialogNode}
      <ConnectionRecoverySplash />
    </AppShellErrorBoundary>
    </ToastProvider>
  );
}
