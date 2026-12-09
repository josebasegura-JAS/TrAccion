import { describe, expect, it } from 'vitest';
import { selectedScenarioForYear } from './budgetReviewContext';

describe('ejercicio de comparación y ejecución', () => {
  it('nunca recupera una selección de otro ejercicio', () => {
    const rows = [
      { id: 'a', year: 2026, selectedForExecution: true, deletedAt: null },
      { id: 'b', year: 2027, selectedForExecution: false, deletedAt: null },
      { id: 'c', year: 2027, selectedForExecution: true, deletedAt: '2026-12-01' },
    ];
    expect(selectedScenarioForYear(rows, 2027)).toBeNull();
    expect(selectedScenarioForYear(rows, 2026)?.id).toBe('a');
    expect(selectedScenarioForYear([...rows, { id: 'd', year: 2027, selectedForExecution: true, deletedAt: null }], 2027)?.id).toBe('d');
  });
});
