import type { AppView } from '../navigation/navigation';

export interface AppNavigationReturnTarget {
  view: 'comite' | 'paritaria' | 'coordinacion';
  recordId: string;
  pointId?: string;
}

export interface AppNavigationBusTarget {
  view: AppView;
  recordId?: string;
  pointId?: string;
  sourceSessionId?: string;
  returnTo?: AppNavigationReturnTarget;
}

export function getNavigationReturnLabel(target: AppNavigationReturnTarget): string {
  return target.view === 'coordinacion' ? 'Volver al punto de Coordinación' : target.view === 'comite' ? 'Volver a la sesión de Comité' : 'Volver a la sesión de Paritaria';
}

const APP_NAVIGATION_EVENT = 'traccion:app-navigation';

export function navigateInApp(target: AppNavigationBusTarget): void {
  window.dispatchEvent(
    new CustomEvent<AppNavigationBusTarget>(APP_NAVIGATION_EVENT, {
      detail: target,
    }),
  );
}

export function subscribeToAppNavigation(
  listener: (target: AppNavigationBusTarget) => void,
): () => void {
  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<AppNavigationBusTarget>;
    const target = customEvent.detail;
    if (!target?.view) return;
    listener(target);
  };

  window.addEventListener(APP_NAVIGATION_EVENT, handler);
  return () => window.removeEventListener(APP_NAVIGATION_EVENT, handler);
}
