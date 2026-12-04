import { expect, test, type Page } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { createSharedDatabaseDirectory, launchTraccionElectron, navigateToModule, type ElectronTestApp } from './electronTestUtils';

async function openEmployee(page: Page, name: string) {
  await page.getByText(name, { exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Plantilla: alta, edición, lectura desde otro perfil y eliminación persistente', async () => {
  test.setTimeout(90_000);
  const directory = await createSharedDatabaseDirectory();
  let first: ElectronTestApp | undefined;
  let second: ElectronTestApp | undefined;
  const initialName = 'Persona E2E inicial';
  const editedName = 'Persona E2E corregida';
  try {
    first = await launchTraccionElectron({ sharedDatabaseDirectory: directory });
    const page = first.page;
    await navigateToModule(page, 'Personas', 'Plantilla');
    await page.getByRole('button', { name: 'Nueva persona' }).click();
    const create = page.getByRole('dialog', { name: 'Nueva persona' });
    await expect(create.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await create.getByLabel(/^Empleado/).fill('98765');
    await create.getByLabel(/^Nombre y apellidos/).fill(initialName);
    await create.getByRole('button', { name: 'Guardar' }).click();
    await expect(create).not.toBeVisible();
    await expect(page.getByText(initialName, { exact: true }).first()).toBeVisible();

    const edit = await openEmployee(page, initialName);
    await expect(edit.getByLabel(/^Empleado/)).toHaveAttribute('readonly', '');
    await expect(edit.getByLabel(/^Nombre y apellidos/)).toBeEditable();
    await edit.getByLabel(/^Nombre y apellidos/).fill(editedName);
    await edit.getByRole('button', { name: 'Guardar' }).click();
    await expect(edit).not.toBeVisible();
    await expect(page.getByText(editedName, { exact: true }).first()).toBeVisible();
    await first.close();
    first = undefined;

    // Un perfil nuevo no puede recuperar los datos de la caché del anterior.
    second = await launchTraccionElectron({ sharedDatabaseDirectory: directory });
    await navigateToModule(second.page, 'Personas', 'Plantilla');
    await expect(second.page.getByText(initialName, { exact: true })).toHaveCount(0);
    const persisted = await openEmployee(second.page, editedName);
    await expect(persisted.getByLabel(/^Empleado/)).toHaveValue('98765');
    await expect(persisted.getByLabel(/^Nombre y apellidos/)).toHaveValue(editedName);
    await expect(persisted.getByRole('button', { name: 'Eliminar' })).toBeEnabled();
    await persisted.getByRole('button', { name: 'Eliminar' }).click();
    await expect(persisted).not.toBeVisible();
    await expect(second.page.getByText(editedName, { exact: true })).toHaveCount(0);
    await second.close();
    second = undefined;

    first = await launchTraccionElectron({ sharedDatabaseDirectory: directory });
    await navigateToModule(first.page, 'Personas', 'Plantilla');
    await expect(first.page.getByText(editedName, { exact: true })).toHaveCount(0);
    await expect(first.page.getByText('No hay personas que coincidan con los filtros.')).toBeVisible();
  } finally {
    await second?.close();
    await first?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('dos bases aisladas: los registros creados en una no aparecen en la otra', async () => {
  test.setTimeout(90_000);
  const directoryA = await createSharedDatabaseDirectory();
  const directoryB = await createSharedDatabaseDirectory();
  let a: ElectronTestApp | undefined;
  let b: ElectronTestApp | undefined;
  const title = 'Tarea exclusiva de base A';
  try {
    a = await launchTraccionElectron({ sharedDatabaseDirectory: directoryA });
    await navigateToModule(a.page, 'Operativa diaria', 'Tareas');
    await a.page.getByRole('button', { name: /Nueva tarea/ }).click();
    const dialog = a.page.getByRole('dialog', { name: 'Nueva tarea' });
    await dialog.getByLabel('Título').fill(title);
    await dialog.getByRole('region', { name: 'Acciones rápidas' }).getByRole('button', { name: 'Guardar' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(a.page.getByText(title, { exact: true }).first()).toBeVisible();

    b = await launchTraccionElectron({ sharedDatabaseDirectory: directoryB });
    await navigateToModule(b.page, 'Operativa diaria', 'Tareas');
    await expect(b.page.getByText(title, { exact: true })).toHaveCount(0);
    const otherTitle = 'Tarea exclusiva de base B';
    await b.page.getByRole('button', { name: /Nueva tarea/ }).click();
    const other = b.page.getByRole('dialog', { name: 'Nueva tarea' });
    await other.getByLabel('Título').fill(otherTitle);
    await other.getByRole('region', { name: 'Acciones rápidas' }).getByRole('button', { name: 'Guardar' }).click();
    await expect(other).not.toBeVisible();
    await expect(b.page.getByText(otherTitle, { exact: true }).first()).toBeVisible();
    await a.page.bringToFront();
    await expect(a.page.getByText(title, { exact: true }).first()).toBeVisible();
    await expect(a.page.getByText(otherTitle, { exact: true })).toHaveCount(0);
  } finally {
    await b?.close();
    await a?.close();
    await rm(directoryA, { recursive: true, force: true });
    await rm(directoryB, { recursive: true, force: true });
  }
});
