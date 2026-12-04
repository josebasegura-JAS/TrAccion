import { expect, test, type Page } from '@playwright/test';
import {
  createSharedDatabaseDirectory,
  launchTraccionElectron,
  launchTraccionElectronWithIsolatedSharedDatabase,
  navigateToModule,
} from './electronTestUtils';

const TICKET_RESTAURANTE_GROUP = 'Herramientas';
const TICKET_RESTAURANTE_MODULE = 'Ticket Restaurante';

async function openCalendars(page: Page): Promise<void> {
  const sections = page.getByRole('navigation', { name: 'Secciones de Ticket Restaurante' });
  await sections.getByRole('button', { name: 'Configuración', exact: true }).click();
  await sections.getByRole('button', { name: 'Calendarios', exact: true }).click();
  await expect(page.getByLabel('Nombre calendario')).toBeVisible();
}

async function expectNoConsoleErrors(page: Page, action: () => Promise<void>): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await action();
  expect(errors).toEqual([]);
}

test('flujo crítico: crear un calendario de Ticket Restaurante desde UI y verificar que queda visible', async () => {
  const { page, close } = await launchTraccionElectronWithIsolatedSharedDatabase();
  const calendarName = `E2E calendario ${Date.now()}`;

  try {
    await expectNoConsoleErrors(page, async () => {
      await navigateToModule(page, TICKET_RESTAURANTE_GROUP, TICKET_RESTAURANTE_MODULE);
      await openCalendars(page);

      await page.getByLabel('Nombre calendario').fill(calendarName);
      await page.getByRole('button', { name: 'Guardar', exact: true }).click();

      // El guardado es async contra SQLite; esperamos a que el nuevo
      // calendario aparezca seleccionado en el desplegable, y a que no
      // haya quedado ningún aviso de error visible en pantalla.
      await expect(page.getByLabel('Selector calendario')).toContainText(calendarName, {
        timeout: 10_000,
      });
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  } finally {
    await close();
  }
});

test('flujo crítico: dos usuarios sobre el mismo traccion.sqlite detectan el conflicto de edición simultánea', async () => {
  // Simula el escenario real de producción: 2-3 personas del equipo RRLL
  // abriendo TrAccion.exe contra el mismo traccion.sqlite en la unidad de
  // red (SMB). Aquí, en vez de una unidad de red, usamos una carpeta local
  // compartida entre dos instancias de Electron, preconfigurada vía
  // sqlite-preferences.json (el mismo mecanismo que usa "Cambiar ubicación
  // de base de datos" en Ajustes).
  const sharedDatabaseDirectory = await createSharedDatabaseDirectory();
  const calendarName = `E2E concurrencia ${Date.now()}`;

  const userA = await launchTraccionElectron({ sharedDatabaseDirectory });
  try {
    // Usuaria A crea el calendario que después se disputarán las dos.
    await navigateToModule(userA.page, TICKET_RESTAURANTE_GROUP, TICKET_RESTAURANTE_MODULE);
    await openCalendars(userA.page);
    await userA.page.getByLabel('Nombre calendario').fill(calendarName);
    await userA.page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(userA.page.getByLabel('Selector calendario')).toContainText(calendarName, {
      timeout: 10_000,
    });

    await expect(userA.page.getByLabel('Selector calendario').locator('option:checked')).toHaveText(calendarName);
    const calendarId = await userA.page.getByLabel('Selector calendario').inputValue();

    // Usuaria B abre TrAccion después de que el calendario ya existe en el
    // traccion.sqlite compartido, así que lo carga con su updatedAt actual.
    const userB = await launchTraccionElectron({ sharedDatabaseDirectory });
    try {
      await navigateToModule(userB.page, TICKET_RESTAURANTE_GROUP, TICKET_RESTAURANTE_MODULE);
      await openCalendars(userB.page);
      // Detener solo la sincronización de B, dejando activos los relojes,
      // fotogramas y callbacks de IPC que necesita un guardado real.
      const staleRevision = await userB.page.evaluate(async ({ syncUrl, storeUrl, id }) => {
        const sync = await import(syncUrl);
        sync.stopExternalDataSyncPolling();
        // Barrera explícita: terminar la carga inicial antes de que A escriba.
        await sync.forceExternalDataRefreshAfterRecovery();
        sync.stopExternalDataSyncPolling();
        const { useTicketRestauranteStore } = await import(storeUrl);
        const calendars: Array<{ id: string; updatedAt: string }> = useTicketRestauranteStore.getState().calendars;
        return calendars.find(calendar => calendar.id === id)?.updatedAt;
      }, {
        syncUrl: '/src/services/externalDataSync.ts',
        storeUrl: '/src/features/ticket-restaurante/store/useTicketRestauranteStore.ts',
        id: calendarId,
      });
      expect(staleRevision).toBeTruthy();
      await expect(userB.page.getByLabel('Selector calendario')).toContainText(calendarName, {
        timeout: 10_000,
      });

      await expect(userB.page.getByLabel('Selector calendario')).toHaveValue(calendarId);

      // B entra en modo edición del calendario, fijando en memoria el
      // updatedAt que tenía el registro justo antes de que A lo modifique.
      await userB.page.getByRole('button', { name: 'Editar' }).click();
      await expect(userB.page.getByText('Editar calendario')).toBeVisible();

      // A modifica y guarda el mismo calendario primero (activa/desactiva).
      // El botón cambia de etiqueta ("Activar" <-> "Desactivar") una vez que
      // el toggle se ha aplicado, así que usamos ese cambio como señal de
      // que la escritura en SQLite ya se ha completado.
      await userA.page.bringToFront();
      const toggleButton = userA.page.getByRole('button', { name: /^(Desactivar|Activar)$/ });
      const labelBeforeToggle = await toggleButton.innerText();
      await toggleButton.click();
      await expect(toggleButton).not.toHaveText(labelBeforeToggle, { timeout: 10_000 });

      const committedByA = await userA.page.evaluate(async (id) => {
        const snapshot = await window.traccion!.loadTicketRestauranteCalendarRecords!();
        return snapshot.records.find(record => record.id === id);
      }, calendarId);
      expect(committedByA).toBeDefined();
      expect(JSON.parse(committedByA!.value)).toMatchObject({
        nombre: calendarName, activo: labelBeforeToggle === 'Activar',
      });

      expect(committedByA!.updatedAt).not.toBe(staleRevision);
      const revisionInB = await userB.page.evaluate(async ({ storeUrl, id }) => {
        const { useTicketRestauranteStore } = await import(storeUrl);
        const calendars: Array<{ id: string; updatedAt: string }> = useTicketRestauranteStore.getState().calendars;
        return calendars.find(calendar => calendar.id === id)?.updatedAt;
      }, { storeUrl: '/src/features/ticket-restaurante/store/useTicketRestauranteStore.ts', id: calendarId });
      expect(revisionInB).toBe(staleRevision);

      // B conserva la revisión anterior; el intento debe llegar a SQLite real.
      await userB.page.bringToFront();
      const editedName = `${calendarName} (editado por B)`;
      await userB.page.getByLabel('Nombre calendario').fill(editedName);
      await expect(userB.page.getByLabel('Nombre calendario')).toHaveValue(editedName);
      await userB.page.getByRole('button', { name: 'Guardar', exact: true }).click();

      const conflictDialog = userB.page.getByRole('dialog', { name: 'Información', exact: true });
      await expect(conflictDialog).toBeVisible({ timeout: 10_000 });
      await expect(conflictDialog).toContainText('Información');
      await expect(conflictDialog).toContainText('modificado por otro usuario');
      await conflictDialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
      await expect(conflictDialog).not.toBeVisible();

      const afterConflict = await userA.page.evaluate(async (id) => {
        const snapshot = await window.traccion!.loadTicketRestauranteCalendarRecords!();
        return snapshot.records.find(record => record.id === id);
      }, calendarId);
      // No basta con un aviso: la escritura rechazada no debe cambiar los
      // datos ni el token que confirmó el primer usuario.
      expect(afterConflict?.value).toBe(committedByA!.value);
      expect(afterConflict?.updatedAt).toBe(committedByA!.updatedAt);
      expect(afterConflict?.value).not.toContain(editedName);
    } finally {
      await userB.close();
    }
  } finally {
    await userA.close();
    const { rm } = await import('node:fs/promises');
    await rm(sharedDatabaseDirectory, { recursive: true, force: true });
  }
});

test('Ticket Restaurante revisa diciembre para el pedido de enero', async () => {
  const { page, close } = await launchTraccionElectronWithIsolatedSharedDatabase();
  try {
    await navigateToModule(page, TICKET_RESTAURANTE_GROUP, TICKET_RESTAURANTE_MODULE);
    const year = page.getByRole('spinbutton', { name: 'Año de trabajo' });
    const month = page.getByRole('combobox', { name: 'Mes de trabajo' });
    await year.fill('2026');
    await month.selectOption('12');
    await page.getByRole('button', { name: 'Mes siguiente', exact: true }).click();
    await expect(year).toHaveValue('2027');
    await expect(month).toHaveValue('1');
    await expect(page.getByText('Ausencias · Diciembre 2026', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Ausencias pendientes de revisión', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ausencias · diciembre de 2026', exact: true })).toBeVisible();
    await expect(page.getByText(/Pedido de enero de 2027/)).toBeVisible();
  } finally {
    await close();
  }
});

test('Ticket Restaurante conserva periodos distintos para pedido, manutenciones y cotización', async () => {
  const { page, close } = await launchTraccionElectronWithIsolatedSharedDatabase();
  try {
    await navigateToModule(page, TICKET_RESTAURANTE_GROUP, TICKET_RESTAURANTE_MODULE);
    const orderYear = page.getByRole('spinbutton', { name: 'Año de trabajo' });
    const orderMonth = page.getByRole('combobox', { name: 'Mes de trabajo' });
    await orderYear.fill('2027');
    await orderMonth.selectOption('1');

    const openExpenses = page.getByRole('button', { name: 'Manutenciones pendientes de revisión', exact: true });
    const expenseMonth = page.getByRole('combobox', { name: 'Selector mes manutenciones' });
    const expenseYear = page.getByRole('spinbutton', { name: 'Selector mes manutenciones año' });
    await openExpenses.click();
    await expect(expenseMonth).toHaveValue('1');
    await expect(expenseYear).toHaveValue('2027');
    await page.getByRole('button', { name: 'Mes anterior', exact: true }).click();
    await expect(expenseMonth).toHaveValue('12');
    await expect(expenseYear).toHaveValue('2026');
    const review = page.getByRole('checkbox', { name: 'Marcar manutenciones como revisadas', exact: true });
    const reviewPanel = page.getByRole('region', { name: 'Revisión de manutenciones' });
    await expect(review).not.toBeVisible();
    await expect(reviewPanel).toContainText('Diciembre 2026');
    await reviewPanel.getByRole('button', { name: 'Volver al periodo de revisión', exact: true }).click();
    await expect(expenseMonth).toHaveValue('1');
    await expect(expenseYear).toHaveValue('2027');
    // La casilla controlada refleja la revisión confirmada en SQLite, no
    // el clic optimista. Esperar al resultado de la escritura asincrónica.
    await expect(review).not.toBeChecked();
    await review.click();
    await expect(review).toBeChecked();
    await expect(review).toBeEnabled();
    await expect(reviewPanel).toContainText('Revisión completada.');
    await page.getByRole('button', { name: 'Mes anterior', exact: true }).click();
    await expect(expenseMonth).toHaveValue('12');
    await expect(expenseYear).toHaveValue('2026');

    const sections = page.getByRole('navigation', { name: 'Secciones de Ticket Restaurante' });
    const contributionMonth = page.getByRole('combobox', { name: 'Selector mes cálculo' });
    const contributionYear = page.getByRole('spinbutton', { name: 'Selector mes cálculo año' });
    await sections.getByRole('button', { name: 'Consultas e histórico', exact: true }).click();
    await contributionYear.fill('2025');
    await contributionMonth.selectOption('8');
    await sections.getByRole('button', { name: 'Gestión mensual', exact: true }).click();
    await expect(orderYear).toHaveValue('2027');
    await expect(orderMonth).toHaveValue('1');

    // Una revisión confirmada ya no ofrece el aviso de pendiente.
    await expect(openExpenses).not.toBeVisible();
    await page.getByRole('button', { name: 'Ausencias pendientes de revisión', exact: true }).click();
    await sections.getByRole('button', { name: 'Manutenciones', exact: true }).click();
    await expect(expenseMonth).toHaveValue('1');
    await expect(expenseYear).toHaveValue('2027');
    await expect(review).toBeChecked();
    await sections.getByRole('button', { name: 'Consultas e histórico', exact: true }).click();
    await expect(contributionYear).toHaveValue('2025');
    await expect(contributionMonth).toHaveValue('8');
  } finally {
    await close();
  }
});

test('el logotipo protege los cambios de calendario y guardar el nombre conserva las fechas', async () => {
  const { page, close } = await launchTraccionElectronWithIsolatedSharedDatabase();
  try {
    await navigateToModule(page, TICKET_RESTAURANTE_GROUP, TICKET_RESTAURANTE_MODULE);
    await openCalendars(page);
    const logo = page.getByRole('button', { name: 'TrAcción — volver al panel principal' });
    const guard = page.getByRole('dialog', { name: 'Cambios sin guardar' });
    const name = page.getByLabel('Nombre calendario');
    const calendarName = 'Calendario ficticio de navegación';
    await name.fill(calendarName);

    await logo.click();
    await expect(guard).toContainText('se perderán');
    await guard.getByRole('button', { name: 'Seguir editando' }).click();
    await expect(name).toHaveValue(calendarName);
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    const selected = page.getByLabel('Selector calendario').locator('option:checked');
    await expect(selected).toHaveText(calendarName);

    await page.getByRole('button', { name: 'Editar', exact: true }).click();
    const updatedName = calendarName + ' editado';
    await name.fill(updatedName);
    const year = await page.getByLabel('Selector año').inputValue();
    const date = `${year}-01-05`;
    const normalDay = page.getByRole('button', { name: date, exact: true });
    const excludedDay = page.getByRole('button', { name: date + ' sin ticket', exact: true });
    await normalDay.click();

    await logo.click();
    await expect(guard).toContainText('se perderán');
    await guard.getByRole('button', { name: 'Seguir editando' }).click();
    await expect(name).toHaveValue(updatedName);
    await expect(excludedDay).toBeVisible();

    const saveDates = page.getByRole('button', { name: 'Guardar cambios', exact: true }).first();
    await saveDates.click();
    await expect(saveDates).toBeDisabled();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(selected).toHaveText(updatedName);
    await expect(excludedDay).toBeVisible();

    await excludedDay.click();
    await logo.click();
    await guard.getByRole('button', { name: 'Salir sin guardar' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard RRLL' })).toBeVisible();
    await navigateToModule(page, TICKET_RESTAURANTE_GROUP, TICKET_RESTAURANTE_MODULE);
    await openCalendars(page);
    await expect(selected).toHaveText(updatedName);
    await expect(excludedDay).toBeVisible();
  } finally {
    await close();
  }
});
