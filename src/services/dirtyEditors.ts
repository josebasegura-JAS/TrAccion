const dirtyEditors = new Map<string, boolean>();

export function setEditorDirty(
  editorId: string,
  isDirty: boolean,
  { recoverableOnNavigation = true }: { recoverableOnNavigation?: boolean } = {},
): void {
  if (isDirty) dirtyEditors.set(editorId, recoverableOnNavigation);
  else dirtyEditors.delete(editorId);
}

export function unregisterDirtyEditor(editorId: string): void {
  dirtyEditors.delete(editorId);
}

export function getDirtyEditorCount(): number {
  return dirtyEditors.size;
}

export function hasDirtyEditors(): boolean {
  return dirtyEditors.size > 0;
}

export function hasUnrecoverableDirtyEditors(): boolean {
  return Array.from(dirtyEditors.values()).includes(false);
}
