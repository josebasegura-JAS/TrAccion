# T11C.2 — Electron E2E workers

Run 46391019176, 30/11/2026. Validación ordinaria 46391019076: success.

| Orden | Workers | Segundos | Superados | Fallidos |
|---|---:|---:|---:|---:|
| 1,2,3 | 1 | 101.63 | 12 | 0 |
| 1,2,3 | 2 | 226.27 | 5 | 7 |
| 1,2,3 | 3 | 268.88 | 3 | 9 |
| 2,3,1 | 2 | 203.85 | 11 | 1 |
| 2,3,1 | 3 | 228.44 | 2 | 10 |
| 2,3,1 | 1 | 124.13 | 12 | 0 |
| 3,1,2 | 3 | 212.17 | 3 | 9 |
| 3,1,2 | 1 | 79.04 | 12 | 0 |
| 3,1,2 | 2 | 79.76 | 12 | 0 |

Decisión: mantener un worker Electron. Dos y tres descartados: fallan 8 y 28 pruebas respectivamente; medianas 203.85 y 228.44 s frente a 101.63 s. Los logs muestran timeouts de navegación, localizadores y pruebas; causa raíz no demostrada. No aumentar timeouts, introducir retries ni alterar aserciones. Cinco workers Vitest se mantienen.

El benchmark completo terminó las nueve mediciones. El job 1,2,3 quedó rojo porque el último proceso devolvió 1 y PowerShell propagó LASTEXITCODE pese a superar la referencia serial. Se conserva la puerta explícita de referencia serial y se termina con exit 0 únicamente después de verificarla. Los fallos experimentales siguen registrados en JSON, logs y artefactos. Benchmark exclusivamente manual (workflow_dispatch depende del reconocimiento en rama por defecto); no repetir automáticamente una comparación ya concluyente.
