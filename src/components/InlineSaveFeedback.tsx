import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { notificationLayout } from './ui/notificationStyles';
import {
  isPersistenceFeedbackSilent,
  subscribeToPersistenceFeedback,
  type PersistenceFeedback,
} from '../services/persistence';

const DEFAULT_VISIBLE_MS = 1800;

type InlineSaveFeedbackProps = {
  visibleMs?: number;
};

export function InlineSaveFeedback({ visibleMs = DEFAULT_VISIBLE_MS }: InlineSaveFeedbackProps) {
  const [message, setMessage] = useState<string | null>(null);
  const lastConfirmationRef = useRef<string | null>(null);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const pendingOperations = new Set<string>();
    let batchFailed = false;
    let subscribing = true;
    const clearHideTimer = () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    const unsubscribe = subscribeToPersistenceFeedback((next: PersistenceFeedback) => {
      if (isPersistenceFeedbackSilent(next)) return;

      const key = next.key ?? '__global__';
      // El indicador global conserva el progreso y los errores. Una
      // confirmación antigua no puede seguir visible al empezar otro guardado.
      if (next.kind === 'saving') {
        if (pendingOperations.size === 0) batchFailed = false;
        pendingOperations.add(key);
        clearHideTimer();
        setMessage(null);
        return;
      }

      pendingOperations.delete(key);
      if (next.kind === 'error') {
        batchFailed = pendingOperations.size > 0;
        clearHideTimer();
        setMessage(null);
        return;
      }

      // No repetir el éxito histórico que la suscripción entrega al montar
      // otra pantalla, ni dar por terminadas operaciones todavía pendientes.
      if (subscribing || pendingOperations.size > 0) return;
      if (batchFailed) {
        batchFailed = false;
        return;
      }

      const confirmation = JSON.stringify([key, next.updatedAt]);
      if (confirmation === lastConfirmationRef.current) return;
      lastConfirmationRef.current = confirmation;
      clearHideTimer();
      setMessage(next.message?.trim() || 'Guardado');

      timeoutRef.current = window.setTimeout(() => {
        setMessage(null);
        timeoutRef.current = null;
      }, visibleMs);
    });
    subscribing = false;

    return () => {
      unsubscribe();
      clearHideTimer();
    };
  }, [visibleMs]);

  // El marcador permanece montado para que GlobalBusyIndicator sepa que esta
  // pantalla ya dispone de confirmación inline y no repita el estado "saved".
  if (!message) {
    return <span aria-hidden="true" className="hidden" data-inline-save-feedback="true" />;
  }

  return (
    <span
      aria-atomic="true"
      aria-live="polite"
      className={notificationLayout.inlineSaved}
      data-inline-save-feedback="true"
      role="status"
      title={message}
    >
      <CheckCircle2 aria-hidden="true" size={15} />
      <span>Guardado</span>
    </span>
  );
}
