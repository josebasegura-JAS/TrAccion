# Consolidación UX/UI de TrAcción 2.0

- Commit inicial de `main` y de la rama de integración: `ffa95964a8e2539110071ecb82f5220454258940`.
- Rama de integración: `ux-consolidation-2.0`.
- Regla de continuación: partir del último commit integrado y contrastar el estado y los checks con GitHub antes de iniciar la actuación siguiente.

## Línea base

La [PR #633](https://github.com/josebasegura-JAS/TrAccion/pull/633) pasó los cuatro grupos de validación. Su commit `00cd6279fa1b648106d0d2a50783b152b23436a0` tiene el mismo árbol Git que el commit inicial de integración.

En Cloud Linux pasaron TypeScript, ESLint, build, Playwright web (1 prueba) y Electron (10 pruebas). Las pruebas de Electron usaron perfiles temporales y una SQLite local ficticia, incluida una comprobación con dos clientes. Vitest en Node 24 ejecutó 2.174 pruebas aprobadas y 6 omitidas. El comando de cobertura devolvió un error por el umbral de funciones de `electron/ipc/**` (78,57 % frente al 79 %), presente antes de los cambios.

## Actuaciones

| Orden | Actuación | Estado | PR | Commit integrado |
| --- | --- | --- | --- | --- |
| 01 | Ticket Restaurante · periodos de revisión | integrada | [#634](https://github.com/josebasegura-JAS/TrAccion/pull/634) | `fc2a2233f5b918b2021d5f3edf062f3792e53849` |
| 02 | Ticket Restaurante · contexto temporal | integrada | [#635](https://github.com/josebasegura-JAS/TrAccion/pull/635) | `1a7abe7f771452b7a32d1d75a8d7c000577e07f9` |
| 03 | Ticket Restaurante · prevención de errores | integrada | [#636](https://github.com/josebasegura-JAS/TrAccion/pull/636) | `746ff49c193a76dd89334f918ac7f4bc013846ea` |
| 04 | Protección de borradores y navegación | integrada | [#637](https://github.com/josebasegura-JAS/TrAccion/pull/637) | `538f6e4143ca742026a46946e3478b936bc3e2eb` |
| 05 | Contratos funcionales y UX | integrada | [#638](https://github.com/josebasegura-JAS/TrAccion/pull/638) | `5ddadba35d9c3bf52be450680ca2bd3dda169f03` |
| 06 | Patrones de pantalla y componentes | integrada | [#639](https://github.com/josebasegura-JAS/TrAccion/pull/639) | `3534efc0773ac2711de00410ee29ab5979a02ab5` |
| 07 | Feedback y estados | integrada | [#640](https://github.com/josebasegura-JAS/TrAccion/pull/640) | `6ade562e4478bc6518cc9cf8dfdb883082e77233` |
| 08 | Ticket Restaurante · reorganización principal | integrada | [#641](https://github.com/josebasegura-JAS/TrAccion/pull/641) | `166d94d7dfeda07e77869f00088b1311304923f3` |
| 09 | Ticket Restaurante · integración de entradas | integrada | [#642](https://github.com/josebasegura-JAS/TrAccion/pull/642) | `ec7343302cb9dd7e8de81b9b71b59c036d80dbf2` |
| 10 | Ticket Restaurante · gestión por excepciones y pedido | integrada | [#643](https://github.com/josebasegura-JAS/TrAccion/pull/643) | `e2b533b86f24699413d97ad599ac18ad304f8f7c` |
| 11 | Lotería | integrada | [#644](https://github.com/josebasegura-JAS/TrAccion/pull/644) | `55d52564d21950490a615f2d30376f73635f190d` |
| 12 | Teletrabajo | integrada | [#646](https://github.com/josebasegura-JAS/TrAccion/pull/646) | `684f2191f8e7d7919e0ba722970d6bd8ce9758cb` |
| 13 | Comité, Paritaria, Actas y Coordinación | integrada | [#647](https://github.com/josebasegura-JAS/TrAccion/pull/647) | `71079ec37341b4e5cce0c024c6cb67b7c36413c4` |
| 14 | Actividades Externas y Especiales | integrada | [#648](https://github.com/josebasegura-JAS/TrAccion/pull/648) | `9f67526d2a25278b6a8c78ce0135d006e0636eac` |
| 15 | Ajustes y módulos restantes | integrada | [#649](https://github.com/josebasegura-JAS/TrAccion/pull/649) | `c4c58c8228ae573384c9530bee661b397531c0c0` |
| 16 | Accesibilidad y escalado | integrada | [#650](https://github.com/josebasegura-JAS/TrAccion/pull/650) | `0125432cc88af668d56990fbcee5f335c4921c48` |
| 17 | Eficiencia y coherencia | integrada | [#651](https://github.com/josebasegura-JAS/TrAccion/pull/651) | `997f6071ee2cce02274e44e61dfc1800cd15ae7d` |
| 18 | Auditoría final y regresión integral | validando | [rama de trabajo](https://github.com/josebasegura-JAS/TrAccion/tree/ux/18-auditoria-final) | — |

## 01 · Ticket Restaurante

- El panel mensual contaba las ausencias del mes del pedido, mientras la acción de revisión abría el mes anterior. Ahora los dos usan el mismo periodo de ausencias, identificado en pantalla.
- La invalidación anterior usaba el mes visible cuando se guardaba o eliminaba un registro. Ahora las altas, cambios y eliminaciones reabren cada revisión existente que incluya alguno de los intervalos afectados. Los duplicados sin cambios conservan las marcas.
- Las escrituras conservan el lock compartido y el control de concurrencia. Si se invalida la revisión y después falla la escritura de ausencias, la revisión queda pendiente.
- Las pruebas de regresión cubren el salto diciembre–enero y el paso del pedido al listado de ausencias, los intervalos que cruzan meses, las correcciones y las eliminaciones.
- Pasaron TypeScript, ESLint, build, 193 pruebas de Vitest del módulo, 1 prueba web y 11 pruebas de Electron. La regresión de navegación se ejecuta en Electron con SQLite ficticia, donde los selectores están habilitados.
- La [validación de GitHub Actions](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47311321790) aprobó calidad, Vitest, web, Electron y el control integral en el último commit de la PR. En Cloud Linux pasaron 2.178 pruebas de Vitest y se omitieron 6. Persistió el mismo resultado de cobertura de IPC que en la línea base.

## 02 · Contexto temporal

- Los filtros guardan mes y año juntos y utilizan las mismas reglas de navegación entre periodos.
- Los accesos de Inicio abren ausencias para el mes anterior al pedido y manutenciones para el mes del pedido. En cada listado se pueden consultar otros meses. Cotización conserva su propio filtro.
- La imputación de manutenciones propone el periodo del listado y conserva la confirmación de mes antes de guardar.
- Pasaron TypeScript, ESLint, build, 193 pruebas de Vitest del módulo, 1 prueba web y 12 pruebas de Electron.
- Pasaron los cuatro grupos de [GitHub Actions](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47312707872) y la validación integral en el último commit de la PR.

## 03 · Prevención de errores

- Antes de eliminar un movimiento se confirma su motivo y el número de tickets. La acción actualiza el total a partir de la configuración vigente bajo el lock de módulo.
- Los errores de reactivación, ajustes y eliminación de movimientos se muestran al usuario. Los ajustes fallidos conservan su formulario.
- Si se guardan o eliminan manutenciones pero falla la actualización de la revisión, el mensaje del listado indica ambos resultados. Las importaciones duplicadas conservan la revisión existente.
- Pasaron TypeScript, ESLint, build, 194 pruebas de Vitest del módulo, 1 prueba web y 12 pruebas de Electron. La primera pasada de Electron perdió el formulario de Tareas tras una recarga de Vite durante la edición. La repetición con archivos fijos pasó toda la suite.
- Pasaron los cuatro grupos de [GitHub Actions](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47314580769) y la validación integral en el último commit de la PR.

## 04 · Protección de borradores y navegación

- El logotipo y la navegación común conservan su destino. Los borradores de datos y fechas de calendarios se registran en la protección existente, que avisa de que se perderían al salir del módulo.
- El usuario puede quedarse editando o confirmar el descarte. Cancelar o sustituir un formulario de calendario modificado también pide confirmación.
- Guardar los datos del calendario después de guardar fechas conserva las fechas ya confirmadas en SQLite. El guardado de fechas toma los datos del calendario vigentes bajo el mismo lock utilizado antes.
- Pasaron TypeScript, ESLint, build, 220 pruebas de Vitest, 1 prueba web y 13 pruebas de Electron. La regresión nueva comprobó los borradores y las fechas guardadas en SQLite ficticia.
- Pasaron los cuatro grupos de [GitHub Actions](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47316197192) y la validación integral en el último commit de la PR.

## 05 · Contratos funcionales y UX

- [Contratos de procedimientos](UX-CONTRATOS-PROCEDIMIENTOS.md) recoge los flujos actuales, mejoras propuestas, decisiones e invariantes por módulo y criterios de aceptación.
- Describe los patrones de gestión por registros, procedimientos por fases, consulta e histórico y configuración. Las fórmulas y reglas vigentes se consultan en el contrato de funcionamiento.
- Siguiente actuación tras validar e integrar esta PR: consolidar los patrones de pantalla y componentes compartidos.
- La PR #638 quedó integrada tras superar la [validación de GitHub Actions](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47317348946).

## 06 · Patrones de pantalla y componentes

- Plantilla y Vinculograma reutilizan `Toolbar`, que ya emplean Criterios RRLL y Licencias. Se mantienen los filtros, acciones, estados, tablas y formularios existentes.
- La barra compartida reserva espacio razonable para los filtros y permite que las acciones pasen a otra línea; no se introduce una biblioteca de diseño adicional.
- `PageHeader`, `DataTable`, `CompactTable`, `Field` y `ActionButton` ya ofrecen los patrones requeridos. Se mantienen como referencia sin migraciones masivas ni cambios de lógica. Las migraciones específicas de tablas y formularios se reservan para las actuaciones por módulo.
- Se añaden pruebas del contrato de `Toolbar` (composición, eventos y grupos opcionales). Pendiente la ejecución en GitHub Actions; no se dispone de un checkout local actualizado en esta sesión.
- Primera ejecución de CI: calidad, Vitest y Electron aprobados; web agotó los 5 s esperando la cabecera de Plantilla. El contexto de Playwright mostraba «Abriendo módulo… Plantilla», sin error de render. Se alinea el margen de espera de la cabecera con los 20 s ya previstos para el contenido del módulo, manteniendo las aserciones y el límite total de 30 s. Pendiente nueva validación; no se ha modificado la sincronización ni la lógica de navegación.
- Siguiente actuación tras validar e integrar esta PR: feedback y estados (07).
- La segunda ejecución corrigió web; Vitest agotó 30 s en `databaseActivation.testEnvironment.test.ts` (el mismo test había pasado en 23,38 s). Se relanzaron solo las comprobaciones fallidas, sin modificar pruebas ni persistencia. Los cuatro grupos y la [validación integral](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47324377090) quedaron aprobados. PR #639 integrada.

## 07 · Feedback y estados

- Se evita que una confirmación inline anterior permanezca visible al iniciar un nuevo guardado o producirse un error. No se reproduce un éxito histórico al montar otro módulo; los guardados solapados conservan su contexto por clave.
- El indicador global conserva los errores recientes de otra clave durante su ventana de lectura, incluso si termina un guardado independiente. Se respetan los eventos silenciosos, conflictos, plazos y avisos persistentes existentes.
- Se añaden pruebas de regresión de ambos componentes. Revisión estática realizada; pendiente GitHub Actions. No se modifica SQLite, ni la política de persistencia ni las reglas de negocio.
- Siguiente actuación tras validar e integrar: Ticket Restaurante, reorganización principal (08).
- Las seis nuevas pruebas pasaron en CI. Dos pruebas preexistentes de importación atómica de personas agotaron 5 s; se relanzaron los jobs fallidos sin modificar código. [Validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47328429673) y PR #640 integrada.

## 08 · Ticket Restaurante: reorganización principal

- Navegación visible desde la portada y desde todos los paneles: Gestión mensual, Consultas e histórico y Configuración. Las subsecciones se muestran solo en el área correspondiente, sin scroll horizontal obligatorio.
- Se prioriza la siguiente actuación tras el selector de periodo. Se retiran accesos repetidos y métricas duplicadas; las herramientas de configuración, importación de personas, cotización y balance siguen accesibles en sus paneles.
- Se mantienen los periodos, controles de revisión, formularios, cálculos, exportaciones, locks, confirmaciones, datos y snapshots. Las vistas de consulta siguen independientes. Se adapta la ayuda y los accesos de las pruebas E2E sin eliminar aserciones; se añaden pruebas unitarias de navegación.
- Revisión estática realizada; pendiente GitHub Actions y comprobación visual en Windows. Siguiente actuación: integración de entradas mensuales (09).
- PR #641 integrada tras corregir dos opciones de Testing Library y una importación sin uso. [Validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47336124031).

## 09 · Ticket Restaurante: integración de entradas

- Ausencias, manutenciones y deudas muestran el mes del pedido y el periodo de revisión correspondiente. Se puede marcar la revisión desde su listado y continuar al siguiente panel sin regresar al resumen. Consultar otro mes no permite marcar por error la revisión del pedido; hay una acción de retorno al periodo correspondiente.
- Los accesos de navegación mensual usan el contexto del pedido. Se mantiene la consulta independiente de otros meses y la cotización. El borrador pendiente de manutenciones conserva su periodo al entrar y puede descartarse mediante confirmación, sin tocar registros guardados.
- Las marcas siguen siendo decisiones explícitas, no consecuencias de importar o de no tener registros. Se bloquea marcar como revisada una entrada con importación o borrador pendiente, y se evita repetir una escritura de revisión mientras está guardando. La importación de ausencias conserva la ayuda de origen del fichero.
- Se añaden casos unitarios y se amplía la regresión Electron de periodos para verificar retorno y revisión en SQLite ficticia. No se modifican cálculos, formatos, motor SQLite ni reglas de persistencia. Revisión estática realizada; pendientes GitHub Actions y verificación visual en Windows. Siguiente: UX 10.
- PR #642 integrada tras adaptar la prueba Electron al guardado asíncrono y verificar la marca al volver al listado. [Validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/47339263726).

## 10 · Ticket Restaurante: gestión por excepciones y pedido

- El cálculo mensual comienza por incidencias (sugerencias ENF/ACC, calendario ausente, deuda pendiente, pedido cero no excluido, ajustes, exclusiones y DNI necesario para exportar). Hay filtros específicos, búsqueda y acceso a toda la población ordinaria. Las personas manuales conservan su panel. Se muestra siempre el alcance visible y los totales completos del mes.
- Los filtros son exclusivamente de presentación: no se aplican al cálculo, al Excel A cargar, a las exportaciones completas ni a la fotografía registrada. Cotización conserva su tabla. Se distingue exportar, enviar externamente, registrar y gestionar movimientos. Se pide confirmar el registro del pedido realizado con su periodo y totales; no se exige cerrar revisiones ni se automatizan decisiones de negocio.
- El contador de personas activas del resumen usa la población del mes calculado. El acceso a registrar movimientos se muestra en portada solo si hay pedido registrado.
- Se añaden pruebas de filtrado y confirmación de pedido sin reducir la población registrada. Revisión estática; pendientes GitHub Actions. Por decisión del usuario, la prueba manual integral del EXE y el afinado visual se reservan para después de completar las 18 actuaciones. Siguiente: Lotería (11).
- PR #643 integrada tras [validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48244257898).

## 11 · Lotería

- Un único guardado del borrador completo de campaña en la cabecera, con acceso flotante al salir del viewport. Se eliminan los guardados por etapa que persistían el mismo borrador. Arqueos y movimientos conservan sus acciones específicas y el bloqueo por cambios pendientes.
- Navegación directa entre fases desde los paneles, pendiente de cobro junto a los controles de seguimiento y revisión del seguimiento desde su propio panel. Avisos de cierre con acceso a los controles que permiten resolver los pendientes, conservando las confirmaciones y las reglas de cierre y nueva campaña.
- Se muestran los errores de guardado aunque haya un borrador pendiente. Se inhiben los guardados de campaña simultáneos desde la cabecera y las marcas de fase mientras hay una operación activa; se conservan los mecanismos de concurrencia y recuperación existentes.
- Pruebas de navegación y feedback. Revisión estática; pendientes GitHub Actions y comprobación manual final. Sin cambios en cálculos, almacenamiento, Excel, Outlook ni histórico. Siguiente: Teletrabajo (12).
- PR #644 integrada tras [validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48247205756).

## 12 · Teletrabajo

- Selector de modalidad común a resumen y solicitudes, con contadores del periodo completo antes de filtros. Los indicadores del resumen corresponden a la modalidad elegida. Por resolver incluye pendientes y analizadas; denegadas/desistidas incluye ambos estados. Los accesos limpian filtros de búsqueda y tipo, conservando el periodo y modalidad.
- Navegación a un expediente desde otro módulo abre su periodo y modalidad. Limpiar filtros no cambia el periodo; el selector sigue permitiendo volver al actual. Histórico accesible desde el resumen sin cambiar el periodo de trabajo; conserva su alcance de periodos anteriores y excluye el periodo ya mostrado en la tabla principal.
- Se conservan las reglas de antigüedad, cobertura por día/grupo, clasificación, decisiones administrativas, cierre ordinario y alcances de Excel Dirección. Los nuevos filtros de presentación afectan a las exportaciones de vista actual según su contrato existente, no al informe extraordinario completo.
- Se añaden pruebas de selector y filtros. Revisión estática; pendientes GitHub Actions y comprobación manual final. Siguiente: Comité, Paritaria, Actas y Coordinación (13).
- PR #646 integrada tras [validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48249231642).

## 13 · Comité, Paritaria, Actas y Coordinación

- Las sesiones históricas ofrecen consultar sus actas por `sourceSessionId`, incluidas las cerradas; no se deducen vínculos por título ni fecha. El retorno conserva órgano y sesión y abre el grupo anual correspondiente. La consulta puede reintentarse si falta el histórico.
- Desde un punto de Coordinación se abre su tarea de referencia y se conserva la reunión y el punto para regresar. Si la tarea no está en el conjunto activo, se solicita la carga histórica existente una vez por navegación. El guion con cambios pendientes participa en la protección global y en la confirmación al volver al listado. Se bloquea sustituir una reunión con cambios pendientes por otra mediante navegación directa.
- Los textos de Actas distinguen preparar el correo de enviarlo desde Outlook. Se conserva el comportamiento vigente del plazo de alegaciones y sus transiciones.
- Tres casos de regresión añadidos para referencias exactas, consulta histórica y destino de retorno. Revisión estática; pendientes GitHub Actions y verificación manual de navegación completa y borradores. Sin cambios en cierres, reglas de negocio, formatos ni motor SQLite. Siguiente: Actividades Externas y Especiales (14).
- PR #647 integrada tras [validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48252065749).

## 14 · Actividades Externas y Especiales

- Actividades Externas: bandeja única con DataTable, búsqueda sin distinguir tildes, filtros de trámite/año y contadores del conjunto coincidente. La vista inicial incluye solicitudes por resolver y resoluciones sin comunicar, incluso las rechazadas o denegadas. Se conserva el detalle al cambiar de estado y se indica si queda fuera del filtro. Las acciones de edición y eliminación están en el detalle. Excel espejo sigue usando todas las solicitudes; la impresión representa la vista.
- Especiales: seleccionar o arrastrar .msg importa automáticamente, con reintento explícito ante fallo/resultado parcial. Se impide preparar Outlook mientras se importa; una respuesta anterior no puede sustituir la última selección o restaurar datos después de limpiar. La vista previa muestra destinatarios efectivos Para/CC y avisa cuando el cuerpo se ha editado manualmente. Se conserva el HTML, el asunto, la API de Outlook y las operaciones de libreta. El mensaje de éxito no equivale a envío.
- Revisión estática y pruebas de regresión añadidas para filtros y operaciones asíncronas. Pendientes GitHub Actions y verificación manual final en Windows. No se modifican las transiciones administrativas, formatos de exportación, persistencia ni motor SQLite. Siguiente: Ajustes y módulos restantes (15).
- PR #648 integrada tras [validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48254945468).

## 15 · Ajustes y módulos restantes

- Ajustes: el guardado de rutas compartidas queda visible en la cabecera y el flotante se oculta si esa acción está visible. Se aclara el alcance compartido frente a operaciones de mantenimiento y catálogos. El borrador conserva únicamente rutas editadas; las demás reflejan el estado del store, incluida la carga inicial. Al guardar se combina con el último estado conocido y se rechaza una modificación incompatible de la misma ruta ya observada en ese estado. No sustituye a los controles de persistencia existentes ni garantiza por sí solo exclusión concurrente entre clientes. Se protege la navegación y se permite descartar con confirmación; se conservan las operaciones de conexión, restauración, locks y actualizaciones.
- Presupuestos: el ejercicio de comparación y ejecución es explícito y la selección se limita a ese ejercicio, sin recuperar un escenario elegido de otro año. El año se muestra también al registrar gasto real; eliminar gasto requiere confirmación. Sin cambios en fórmulas, datos ni exportaciones.
- Ayuda Escolar: los indicadores y filtros comparten población de Plantilla no eliminada; se distingue documentación recibida de ausencia de documentación registrada, sin inferir derecho a la ayuda. La tabla incluye consulta de todas las personas. Se calcula el último registro por fecha y se evita repetir el recorrido de archivos por persona. Se mantiene la selección manual ante refrescos de Plantilla y se bloquean importación y archivado simultáneos. Sin cambios en identificación del remitente, archivos, registro ni aprendizaje de email.
- Se priorizan estas incidencias comprobables; no se rediseñan módulos que ya disponen de patrones adecuados (Plantilla, Tareas y otros). Cinco pruebas de regresión añadidas para rutas, ejercicio y seguimiento documental. Revisión estática; pendientes GitHub Actions y prueba manual final. Siguiente: accesibilidad y escalado (16).
- PR #649 integrada tras [validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48258183745).

## 16 · Accesibilidad y escalado

- Diálogos modernos y legacy comparten la identificación de controles tabulables, excluyendo ocultos, inhabilitados y tabindex negativos. Se respeta el orden de tabulación explícito, se mejora la asociación de etiquetas y se permite que el título y el cuerpo del modal se adapten al ancho disponible. Se conserva el comportamiento de Escape y los controles de cierre existentes.
- DataTable: región de desplazamiento accesible por teclado, reordenación mediante Alt+flechas sobre cabeceras, retorno del foco a la columna movida y conservación de las acciones fijas y del redimensionado. No se modifican datos ni preferencias persistidas. Se evita repetir la acción de fila al mantener pulsada la tecla.
- Navegación: estado expandido de grupos, Escape cierra el panel temporal devolviendo el foco, cierre explícito también desfija el panel. Desplazamiento vertical del menú y ancho limitado al viewport. Enlace para saltar al contenido principal. Buscadores y selectores admiten anchos menores; limpiar búsqueda respeta disabled/readOnly.
- Se añaden cuatro casos unitarios y una prueba web a 1093×614 píxeles CSS (aproximación del portátil 1366×768 al 125 %), reforzando las regresiones de foco existentes. Revisión estática; pendientes GitHub Actions y verificación real en Windows al 100/125/150 %, sin afirmar conformidad WCAG ni equivalencia exacta del escalado de Windows. Siguiente: eficiencia, coherencia y simplificación (17).
- PR #650 integrada tras simular scrollTo en jsdom, conservando las comprobaciones. [Validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48270804674).

## 17 · Eficiencia y coherencia

- Preferencias de vista en memoria de la ventana: responsable, atención, acciones y orden de Tareas; tamaño de página de Plantilla; trámite y año de Actividades Externas; tipo de seguimiento de Ayuda Escolar. Se restauran al remontar la pantalla, no tras reiniciar. No se guardan búsquedas nuevas, formularios, identificadores de expedientes, decisiones, periodos de pedido ni alcances de exportación. No se conservan módulos montados ni se añaden suscripciones en segundo plano.
- Tareas incluye los filtros de atención y acciones pendientes en Limpiar todo, sin alterar la ordenación. Actividades Externas permite restablecer la bandeja. Plantilla evita el doble botón de limpieza y memoriza estadísticas y opciones derivadas de la población; el rótulo de la exportación corresponde a los filtros diferidos que producen sus filas. No se afirma una mejora de rendimiento medida.
- Indicador global: no repetir un éxito histórico al suscribirse, conservando avisos pendientes, errores y éxitos nuevos. Se mantienen los banners persistentes de fallos de escritura; no se suprimen avisos de seguridad.
- Regresiones del estado de vista y feedback, revisión estática. Pendientes GitHub Actions y prueba manual final. Siguiente: auditoría final y regresión integral (18).
- PR #651 integrada tras [validación integral aprobada](https://github.com/josebasegura-JAS/TrAccion/actions/runs/48272851596): 338 archivos Vitest, 2235 pruebas aprobadas; web 2 y Electron 13.

## 18 · Auditoría final y regresión integral

- Se detecta divergencia con `main` (`665ece2ccaad6e80915b2e46ff910829a5a70672`): 12 commits exclusivos, siete archivos de Ticket Restaurante. Se integran sus reglas de ausencia en esta rama, conservando la navegación y el control mensual UX. Las importaciones pendientes de clasificar siguen visibles, no permiten confirmar la revisión y participan en la protección de borradores. Guardar reglas no reescribe ausencias históricas. Se actualiza la ayuda y se añaden regresiones.
- Véase [informe de cierre y protocolo de aceptación](UX-CONSOLIDATION-FINAL.md). La validación de #651 corresponde a la revisión anterior a esta reconciliación; no certifica el commit nuevo. No se modifica `main`, ni el mecanismo de distribución ni el motor SQLite.
