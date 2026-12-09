# Cierre técnico de la consolidación UX/UI

Fecha: 9 de diciembre de 2026.

## Alcance y evidencia

- Línea base: `ffa95964a8e2539110071ecb82f5220454258940`.
- Último commit integrado antes de esta actuación: `997f6071ee2cce02274e44e61dfc1800cd15ae7d`.
- Main consultado: `665ece2ccaad6e80915b2e46ff910829a5a70672`.
- Comparación previa: 148 commits exclusivos de integración y 12 de main; 83 archivos del trabajo UX y 7 cambios exclusivos de main, con solapamiento en la página, navegación y ayuda de Ticket Restaurante.
- [Validación de #651](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48272851596): calidad y compilación aprobadas; Vitest 338 archivos y 2235 pruebas (todas aprobadas); web 2, Electron 13; control integral aprobado. Cobertura global de líneas 56,74 %, ramas 76,34 %, funciones 59,94 % y funciones electron/ipc 80,95 %. No comparar directamente con la ejecución inicial Linux (entorno y batería diferentes).
- La nueva revisión debe pasar los cuatro grupos de CI. No se ha ejecutado un checkout local actualizado ni se afirma una auditoría exhaustiva de todas las interacciones o conformidad WCAG. El histórico de actuaciones y sus comprobaciones está en [UX-CONSOLIDATION-PROGRESS](UX-CONSOLIDATION-PROGRESS.md).

## Hallazgo prioritario y corrección

P1 — Divergencia de main: la nueva configuración de ausencias no debe reescribir decisiones individuales ni permitir continuar importaciones con motivos desconocidos. La integración conserva los siete archivos de main, conciliando las tres zonas solapadas con el trabajo UX. Se mantienen los periodos independientes de pedido, ausencias, manutenciones y cotización, el flujo de revisión explícita y los controles de concurrencia existentes. Se añaden casos de clasificación pendiente y cancelación; se exige nuevamente la batería completa. No se modifica el cálculo de tickets, el motor SQLite ni el esquema.

## Protocolo de aceptación manual en Windows

No ejecutar la versión experimental contra producción. Utilizar solo datos ficticios. Seguir [ENTORNO-PRUEBAS-PARAMETROS](ENTORNO-PRUEBAS-PARAMETROS.md). El EXE sin argumento abre producción; usar siempre `--traccion-env=test` y verificar el título PRUEBAS · BASE AISLADA y la carpeta de ensayo independiente. No copiar una base de producción ni sus rutas de documentos, backups, Excel u Outlook. Los destinatarios de prueba deben ser ficticios; no enviar mensajes reales.

| Prioridad | Recorrido | Evidencia y criterio de aceptación |
| --- | --- | --- |
| P0 | Arranque EXE en dos puestos | Arranque sin bloqueo del antivirus; perfil de pruebas, identidad test y directorio SMB separado. Cerrar/reabrir y comprobar los datos ficticios. |
| P0 | SMB, dos usuarios | Guardar registros distintos; conflicto en el mismo registro sin sobrescribir; pérdida y recuperación de cable/Wi-Fi; no falsa confirmación ni guardado perdido. Revisar logs. |
| P0 | Ticket: diciembre/enero, motivos nuevos | Pedido enero, ausencias diciembre; importar código nuevo, comprobar bloqueo de revisión, clasificar Sí/No, guardar reglas y revisar el fichero. Cancelar otro fichero y comprobar que no se guardan ausencias. Reimportar una ausencia con excepción individual y verificar que se conserva. |
| P0 | Ticket: cálculo y pedido | Comparar mismos datos ficticios con resultado esperado; TEX, ENF/ACC, solapes, manutenciones, deuda, exclusiones y ajustes. Excel A cargar completo aunque haya filtros. Registrar pedido confirmado, movimiento positivo y negativo, consulta histórica y cotización independiente. |
| P0 | Borradores y errores | Modificar calendario, guion de Coordinación y rutas. Cancelar navegación y comprobar conservación; confirmar descarte. Simular error/conflicto de guardado y comprobar mensaje y datos. |
| P1 | Tareas y Plantilla | Crear, editar, buscar, filtros de atención/responsable y limpiar todo. Volver de otro módulo. Importación de Plantilla con altas/bajas ficticias, traducciones y exportación coherente. |
| P1 | Teletrabajo | Modalidad y periodo coinciden con contadores; revisar incidencias, resolución y Excel Dirección de prueba; cierre ordinario e histórico. |
| P1 | Comité, Paritaria, Actas y Coordinación | Abrir acta vinculada y volver a sesión exacta; tarea histórica vinculada y retorno al punto. Borrador Outlook y plazo de alegaciones sin enviar a destinatarios reales. |
| P1 | Lotería | Encargo, participantes, cobros, arqueos y cierre; comprobar cada escritura y confirmación; guardar campaña desde cabecera/flotante. |
| P1 | Actividades Externas y Especiales | Resolver y confirmar comunicación ficticia; cambiar filtro sin perder detalle; importar dos .msg de prueba, limpiar y comprobar destinatarios y cuerpo. Abrir borrador sin envío. |
| P1 | Presupuestos, Ayuda Escolar y Ajustes | Selección y gasto por ejercicio; documentación registrada y no registrada; rutas de ensayo y descarte. |
| P1 | Otros módulos y presentación | Abrir Criterios RRLL, Licencias, Sorteos, Vinculograma y Dashboard; alta/consulta/exportación según proceda. 1366×768 y escalado 100/125/150 %, navegación por teclado, foco en modales, tablas y contraste. |

Registrar por caso: commit, equipo, entorno, pasos, resultado esperado/obtenido, capturas sin datos personales y logs cuando proceda. El comportamiento de CI con una SQLite local no demuestra SMB real ni compatibilidad con antivirus, Excel u Outlook.

## Decisión de integración y distribución

1. Integrar la actuación 18 solo tras validación integral y comprobar que la rama de integración contiene el main revisado. Si main vuelve a avanzar, reconciliar y validar la revisión combinada.
2. Generar el EXE experimental en un checkout Windows de esa revisión: Node de .nvmrc, `npm ci --include=dev`, `npm run build`, `npm run portable:build`. Usar toolchain C++ compatible y Python 3.11. No ejecutar version:bump, publicar version.json, reservar tags ni activar distribución. Alternativamente, usar un procedimiento de empaquetado experimental aislado aprobado por IT. El workflow de distribución vigente exige main y no se modifica.
3. Ejecutar el protocolo anterior. Corregir regresiones en la rama; repetir CI y los recorridos afectados.
4. Abrir PR de integración hacia main y exigir todos los checks del resultado combinado. Solo tras aceptación autorizar distribución oficial mediante [VALIDATION](VALIDATION.md).

No aprobar producción únicamente por un CI verde. No se certifican tiempos, escalado Windows real, SMB ni ausencia de alertas de antivirus hasta efectuar las pruebas.
