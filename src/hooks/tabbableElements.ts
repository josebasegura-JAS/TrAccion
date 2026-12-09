const FOCUSABLE_SELECTOR = [
  'a[href]', 'area[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
  'iframe', 'object', 'embed', 'summary', '[contenteditable="true"]', '[contenteditable="plaintext-only"]', '[tabindex]',
].join(',');

/** No confundir elementos presentes en el DOM con controles utilizables por Tab. */
export function isTabbable(element: HTMLElement): boolean {
  const implicitTabStop = !element.hasAttribute('tabindex') && element.matches('summary, [contenteditable="true"], [contenteditable="plaintext-only"]');
  if ((!implicitTabStop && element.tabIndex < 0) || element.matches(':disabled, input[type="hidden"]') ||
    element.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
  for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor instanceof HTMLDetailsElement && !ancestor.open) {
      const summary = Array.from(ancestor.children).find(child => child.tagName === 'SUMMARY');
      if (!summary?.contains(element)) return false;
    }
    const style = window.getComputedStyle(ancestor);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  return true;
}

export function getTabbableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter(isTabbable)
    // Los tabindex positivos preceden al orden natural. Array.sort es estable.
    .sort((a, b) => (a.tabIndex > 0 ? a.tabIndex : Number.MAX_SAFE_INTEGER) - (b.tabIndex > 0 ? b.tabIndex : Number.MAX_SAFE_INTEGER));
}
