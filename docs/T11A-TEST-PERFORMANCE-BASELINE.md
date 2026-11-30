# T11A — Línea base de rendimiento de validación

## Alcance y evidencia

Auditoría de registros de GitHub Actions, no benchmark local. Rama experimental, tras T10B, merge 303b615cfa6a67a21da9858c56023c2510df726e. No se modifican código funcional, tests, umbrales, exclusiones ni configuración en T11A.

Ejecución de referencia: [46373735789](https://github.com/josebasegura-JAS/TrAccion/actions/runs/46373735789), Windows, Node 24 para Vitest, 4 workers, cobertura V8 completa. Calidad, Vitest, web, Electron y validación integral superadas; EXE omitido. 332 archivos, 2244 tests Vitest superados, 12 E2E Electron y 1 web. Cobertura: líneas y statements 56,23 %, funciones 59,17 %, ramas 76,15 %. El ensayo SQLite aislado también pasó.

## Variabilidad observada

| Run | Tests | Vitest (s) | Comando npm con cobertura (s) |
|---|---:|---:|---:|
| 45998370462 | 2181 | 138,16 | 140,07 |
| 45999163928 | 2196 | 150,00 | 151,92 |
| 46005000983 | 2210 | 172,51 | 174,77 |
| 46369212366 | 2231 | 175,65 | 178,23 |
| 46371615809 | 2244 | 161,52 | 163,42 |
| 46373735789 | 2244 | 181,37 | 184,09 |

Las dos últimas ejecuciones tienen la misma suite Vitest: diferencia de 19,85 s (12,3 %) sin añadir tests Vitest. No atribuir automáticamente esa diferencia a una modificación. Los tiempos de fases acumulados entre workers no equivalen al tiempo de pared.

Última ejecución: transform 12,26 s; setup 41,39 s; collect 51,08 s; tests 249,92 s; environment 197,68 s; prepare 50,21 s. Son tiempos acumulados por fases; no sumarlos para calcular el tiempo de pared ni confundirlos con CPU.

## Archivos prioritarios

| Archivo (electron/persistence/ salvo indicación) | Duración reportada (s) | Tests |
|---|---:|---:|
| localBackups.test.ts | 31,30 | 29 |
| sqliteProcessStress.test.ts | 25,02 | 3 |
| sqliteConnection.resilience.test.ts | 15,60 | 3 |
| sqliteConnection.test.ts | 13,89 | 3 |
| sqliteBackupValidation.test.ts | 12,76 | 13 |
| databaseActivation.testEnvironment.test.ts | 11,23 | 4 |
| recordLocks.test.ts | 8,53 | 31 |
| electron/sqlitePersistence.characterization.test.ts | 8,40 | 11 |
| localBackupRestoreValidation.test.ts | 7,12 | 2 |
| electron/sqlitePersistence.coordinationOcc.test.ts | 5,20 | 12 |

Los 10 primeros suman 139,05 s de duración de archivos reportada; los 332 suman 197,95 s (70,2 % de esa suma). 305 archivos están por debajo de 1 s. Esta métrica proviene del reporter JSON, no es tiempo exclusivo de ejecución ni ahorro potencial de pared. No sustituir pruebas nativas por mocks para reducir la cifra.

Observaciones de código: Vitest usa jsdom por defecto y lista explícita de excepciones Node. setup.ts carga jest-dom también en Node. Los tests de conexión abren bases nativas y ejercitan migraciones, los de estrés mantienen procesos independientes, 300 transacciones y terminación abrupta; los de backup usan ficheros reales y validación. No hay evidencia suficiente para atribuir sus tiempos a una espera concreta, a antivirus o a CPU/disco. Medir antes de alterar fixtures o temporizadores.

## Camino crítico y duplicación

Run de referencia, tiempos aproximados inferidos de timestamps del log:

- npm ci: calidad 56 s, Vitest 68 s, Electron 66 s, web 72 s. Caché npm restaurada en las cuatro lanes; no equivale a node_modules instalado. No compartir módulos nativos entre ABI Node y Electron.
- Calidad: typecheck de tests 19 s, lint 13 s, build 27 s.
- Electron: build 30 s, rebuild nativo 4 s, smoke aislado 13 s (incluye compilación TS), Playwright 88 s aproximadamente (reporte redondeado 1,5 min). Los dos nuevos escenarios 12,3 y 10,4 s. Un worker.
- Web: instalación Chromium 17 s (cache miss), Playwright 10,2 s.
- Vitest: comando completo 184,09 s. Es la lane más tardía según timestamps de finalización de validación en esta ejecución.
- npm run build se ejecuta en calidad y Electron; el smoke vuelve a compilar Electron después del build. Revisar reutilización en la misma lane, conservando compilación, prueba de ABI y smoke.

## T11B — experimentos controlados, por orden

1. Inventariar tests puros nuevos y antiguos sin DOM ni almacenamiento. Mover solo casos revisados a Node mediante anotación o glob explícito; comprobar mismos tests y cobertura. No cambiar todos los stores o componentes a Node. Evaluar setup separado por entorno si el beneficio es medible.
2. Comparar 4 workers (control) frente a 3 y, solo si recursos lo permiten, 5; registrar CPU lógica, RAM total y pico, versión Node, runner, duración del comando, fases, resultados y cobertura. Evitar cambios simultáneos. No desactivar aislamiento global de módulos.
3. Instrumentar fases de creación/migración, backup, validación, limpieza y procesos hijos de los 10 archivos costosos. Si la causa es preparación redundante, considerar una plantilla temporal migrada copiada por test, manteniendo casos que prueban migración real desde cero. No reducir transacciones de estrés, timeouts de producto, ni casos de fallo. Usar reloj virtual solo donde no se pruebe temporización real.
4. Comparar al menos tres ejecuciones por variante con la misma suite y runner equivalente, alternando control y variante. Informar mediana y rango. Los tiempos históricos no constituyen un ensayo A/B. Conservar la variante solo si mejora mediana sin degradación relevante de estabilidad o cobertura.

## T11C — Electron y CI

- Medir reutilización de dist-electron ya compilado para el smoke dentro de la misma lane, verificando existencia y procedencia. Conservar comando autónomo de smoke que compile cuando se invoque fuera de CI.
- Evaluar si el build completo de frontend es necesario en la lane Electron que usa Vite dev server; no eliminar build de producción de calidad. Mantener separación de ABI, reconstrucción nativa, smoke y los 12 casos Electron.
- Revisar caché Chromium y descarga; no sustituir npm ci por instalación no determinista. No cachear node_modules sin justificar ABI, integridad y reproducibilidad.
- Mantener un worker Electron hasta demostrar aislamiento de recursos y ausencia de interferencias. No fusionar escenarios si elimina arranques fríos o perfiles independientes.
- Medir duración extremo a extremo y runner-minutos, no solo Vitest.

## Criterios de aceptación

Misma lista de tests (2244 Vitest, 12 Electron, 1 web a esta fecha), cero omitidos nuevos, cero fallos, cobertura sin reducción, umbrales sin relajar, smoke nativo y validación integral correctos. Ningún cambio de comportamiento de producción para acelerar tests. Objetivo orientativo Vitest 90–120 s, no promesa; una mejora reproducible del 15–25 % sería útil como primer resultado. Si la variante no mejora, revertirla.

Persisten límites: no se ha medido CPU/RAM ni coste independiente de cobertura; no se ha ejecutado benchmark A/B ni pruebas SMB físicas. La cobertura global queda por debajo del objetivo orientativo de 70 % de funciones; no confundir optimización de duración con cumplimiento de ese objetivo. Mantener main intacta hasta auditoría y aceptación de EXE experimental.
