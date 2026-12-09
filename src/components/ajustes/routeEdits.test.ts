import { describe, expect, it } from 'vitest';
import { mergeRouteEdits } from './routeEdits';

describe('borrador de rutas compartidas', () => {
  it('sin ediciones muestra los datos cargados de la base sin generar un borrador', () => {
    const latest = { word: 'Word.docx', excel: 'Excel' };
    expect(mergeRouteEdits(latest, {})).toEqual({ routes: latest, conflicts: [] });
  });

  it('mantiene cambios ajenos en rutas no editadas', () => {
    const latest = { word: 'Anterior.docx', excel: 'Nueva carpeta' };
    expect(mergeRouteEdits(latest, { word: { original: 'Anterior.docx', value: 'Nueva.docx' } })).toEqual({
      routes: { word: 'Nueva.docx', excel: 'Nueva carpeta' }, conflicts: [],
    });
    expect(latest.word).toBe('Anterior.docx');
  });

  it('detecta cambios incompatibles en la misma ruta y admite una actualización coincidente', () => {
    const edits = { word: { original: 'Anterior.docx', value: 'Nueva.docx' } };
    expect(mergeRouteEdits({ word: 'Otro.docx' }, edits).conflicts).toEqual(['word']);
    expect(mergeRouteEdits({ word: 'Nueva.docx' }, edits).conflicts).toEqual([]);
  });
});
