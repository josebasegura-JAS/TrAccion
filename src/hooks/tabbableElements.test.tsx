import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getTabbableElements } from './tabbableElements';

afterEach(cleanup);

describe('controles utilizables por Tab', () => {
  it('excluye ocultos, inhabilitados y tabindex negativos, incluyendo descendientes de fieldset y details cerrados', () => {
    render(<div data-testid="container">
      <button>Primero</button>
      <button tabIndex={-2}>Fuera de Tab</button>
      <button disabled>Deshabilitado</button>
      <fieldset disabled><input aria-label="Campo deshabilitado" /></fieldset>
      <div hidden><button>Oculto</button></div>
      <div style={{ display: 'none' }}><button>No visible</button></div>
      <div style={{ visibility: 'hidden' }}><button>Invisible</button></div>
      <details><summary>Opciones</summary><button>Detalle cerrado</button></details>
      <button tabIndex={1}>Prioritario</button>
      <button>Último</button>
    </div>);
    expect(getTabbableElements(screen.getByTestId('container')).map(element => element.textContent)).toEqual([
      'Prioritario', 'Primero', 'Opciones', 'Último',
    ]);
  });
});
