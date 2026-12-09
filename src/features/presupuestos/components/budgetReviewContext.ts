import type { BudgetScenario } from '../domain/presupuestos';

/** La ejecución siempre corresponde al ejercicio elegido, no al escenario abierto en simulación. */
export function selectedScenarioForYear<T extends Pick<BudgetScenario, 'year' | 'selectedForExecution' | 'deletedAt'>>(scenarios: readonly T[], year: number): T | null {
  return scenarios.find((scenario) => !scenario.deletedAt && scenario.year === year && scenario.selectedForExecution) ?? null;
}
