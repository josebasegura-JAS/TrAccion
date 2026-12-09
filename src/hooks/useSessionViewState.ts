import { useEffect, useState } from 'react';

// Preferencias de presentación de la ventana actual. No guardar en SQLite,
// localStorage ni sessionStorage; no utilizar para borradores o expedientes.
const viewPreferences = new Map<string, string | number | boolean>();

export function useSessionViewState<T extends string | number | boolean>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(() => (viewPreferences.get(key) as T | undefined) ?? initialValue);
  useEffect(() => {
    viewPreferences.set(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}
