import { expect, test } from '@playwright/test';

test('muestra Inicio y permite consultar Plantilla sin SQLite compartida', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard RRLL' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Inicio', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Personas', exact: true }).click();
  await page.getByRole('navigation', { name: 'Opciones de Personas' })
    .getByRole('button', { name: 'Plantilla', exact: true }).click();
  // La primera navegación carga el registro de stores de forma diferida en Vite.
  // Usar el mismo margen de carga que la comprobación del contenido del módulo.
  await expect(page.getByRole('heading', { name: 'Plantilla', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#plantilla').getByText('Personas en plantilla', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});


test('navegación por teclado a escala equivalente a portátil al 125 %', async ({ page }) => {
  // 1366x768 a 125 % equivale aproximadamente a 1093x614 píxeles CSS.
  await page.setViewportSize({ width: 1093, height: 614 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard RRLL' })).toBeVisible({ timeout: 20_000 });
  const group = page.getByRole('button', { name: 'Personas', exact: true });
  await group.focus();
  await group.press('Enter');
  await expect(group).toHaveAttribute('aria-expanded', 'true');
  const nav = page.getByRole('navigation', { name: 'Opciones de Personas' });
  await expect(nav).toBeVisible();
  await nav.getByRole('button', { name: 'Plantilla', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(nav).not.toBeVisible();
  await expect(group).toBeFocused();
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await group.press('Enter');
  await nav.getByRole('button', { name: 'Plantilla', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Plantilla', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#plantilla').getByText('Personas en plantilla', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
