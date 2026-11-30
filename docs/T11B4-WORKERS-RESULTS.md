# T11B.4 — resultados y decisión

Run 46386661285, Node 24.22.3, Windows x64, 4 CPU lógicas, 16 GiB RAM disponibles según os.totalmem(). Las nueve ejecuciones completaron 2244 tests en 332 archivos sin fallos ni omitidos. Tiempo del comando directo de Vitest con cobertura (s):

| Workers | Medición A | Medición B | Medición C | Mediana |
|---|---:|---:|---:|---:|
| 3 | 169.95 | 169.88 | 227.15 | 169.95 |
| 4 | 150.79 | 164.03 | 171.40 | 164.03 |
| 5 | 177.96 | 157.43 | 159.28 | 159.28 |

Se conservan cuatro workers en CI y tres en local: cinco reduce la mediana un 2,9 % frente a cuatro, con muestra pequeña, variabilidad y sobreasignación de CPU. No se midió memoria pico. Cobertura de líneas y statements 56,23 %, funciones 59,17 %, ramas 76,14–76,15 %. No se modifican umbrales. El benchmark queda manual; requiere que GitHub reconozca el workflow en la rama por defecto para workflow_dispatch. No es una comprobación rutinaria.

T11C conserva la build completa en calidad, compila Electron una sola vez en su lane y reutiliza el JS para smoke; Playwright sigue usando Vite dev server. El comando autónomo de smoke sigue compilando. Se mantiene la separación ABI y el conjunto completo de pruebas. Medir tiempos antes de concluir ahorro.
