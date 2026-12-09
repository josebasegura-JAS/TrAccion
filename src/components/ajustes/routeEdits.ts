export type RouteEdits<K extends string> = Partial<Record<K, { value: string; original: string }>>;

/** Combinar solo las rutas editadas con el último estado compartido conocido. */
export function mergeRouteEdits<K extends string>(latest: Record<K, string>, edits: RouteEdits<K>): { routes: Record<K, string>; conflicts: K[] } {
  const routes = { ...latest };
  const conflicts: K[] = [];
  for (const key of Object.keys(edits) as K[]) {
    const edit = edits[key];
    if (!edit) continue;
    if (latest[key] !== edit.original && latest[key] !== edit.value) conflicts.push(key);
    routes[key] = edit.value;
  }
  return { routes, conflicts };
}
