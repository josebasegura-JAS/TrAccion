# Contratos funcionales y UX de TrAcción 2.0

Este documento describe los flujos que se revisarán durante la consolidación y cómo aceptar sus cambios. Las reglas vigentes y sus fuentes de código se mantienen en [FUNCIONAMIENTO](FUNCIONAMIENTO.md). Los estados de implantación se registran en [el seguimiento](UX-CONSOLIDATION-PROGRESS.md).

## Patrones de pantalla

| Patrón | Información y acciones | Criterio de aceptación |
| --- | --- | --- |
| Gestión por registros | La cabecera indica el módulo y su acción principal. La tabla reúne filtros, estado y acciones por registro. El formulario mantiene identificador, contexto y campos introducidos. Tareas y Plantilla sirven de referencia. | Se localiza y edita el registro sin perder la selección al cancelar ni reemplazar datos por una actualización de fondo. Los cambios se reflejan tras confirmarse el guardado. |
| Procedimiento por fases | Se ve el periodo o expediente, la fase actual, las incidencias y la siguiente actuación disponible. Se reutilizan las referencias y datos ya seleccionados. | Se puede revisar una fase anterior sin avanzar automáticamente, completar una fase sin repetir datos y volver al mismo expediente. Las decisiones administrativas quedan explícitas. |
| Consulta e histórico | Se distingue el periodo activo de los registros anteriores. El encabezado y la exportación muestran el alcance visible. Los estados de carga, vacío y error explican el resultado de la consulta. | Consultar, ordenar o exportar conserva los registros de origen. Se puede recuperar un expediente cerrado con sus referencias e historial. |
| Configuración | Las opciones de trabajo habitual están junto a su procedimiento. Las operaciones de mantenimiento aparecen en Ajustes con el alcance y las consecuencias visibles. | El usuario identifica qué cambia para su equipo o para todos. Un cambio de base, una restauración o una liberación de bloqueo usan sus controles vigentes. |

Usar [los componentes compartidos](ARCHITECTURE.md#14-ui-compartida) y [el patrón de tablas](table-pattern.md). Una pantalla necesita la información suficiente para decidir y actuar. Un estado de reposo puede quedar sin mensaje. Los conflictos, errores que requieren actuación y guardados de resultado incierto conservan su propio canal de aviso, conforme a la [auditoría de feedback](UX_MENSAJES_AVISOS_AUDITORIA.md).

## Ticket Restaurante

| Flujo actual | Cambio propuesto | Criterios de aceptación |
| --- | --- | --- |
| El proceso mensual da acceso a pedido, ausencias, manutenciones y ajustes. El pedido suele ser del mes siguiente y las ausencias se revisan sobre el anterior al pedido. Cotización tiene su propio periodo. | Concentrar carga, revisión y preparación del pedido en una vista mensual. Mostrar el periodo en cada entrada y mantener accesibles la consulta histórica y la configuración. | El salto diciembre–enero conserva el año. Una ausencia que cruza meses aparece en los periodos que abarca. Modificar registros reabre sus revisiones y conserva las marcas de controles independientes. |
| El motor considera calendarios, vigencias, ausencias, manutenciones, deuda y ajustes. La pantalla muestra sugerencias de bajas o reincorporación. | Ordenar la revisión con las excepciones operativas por delante y ofrecer el desglose de cada caso. | Con las mismas personas, calendarios, precios y entradas se obtienen los mismos importes y tickets. Una sugerencia requiere confirmación para producir una exclusión, reincorporación o ajuste. |
| Se calcula el derecho, se exporta Excel y se registra una fotografía del pedido realizado. Los movimientos posteriores afectan al total solicitado y quedan identificados. | Presentar juntos cálculo, pedido registrado y movimientos, con acciones claras para exportar y registrar. | El Excel mantiene los datos y el formato previsto. Recalcular conserva la fotografía original. Una corrección mantiene su signo, fecha y motivo. Eliminar un movimiento requiere confirmar y mantener el registro si falla la escritura. |
| Cotización y Balance anual consultan los resultados con sus reglas de población, vigencias y cierres. | Dar acceso directo a ambos desde consultas e histórico, mostrando periodo y estado. | Se conservan las cifras y el histórico. Una consulta no reabre, cierra ni modifica un periodo. |

El número de empleado se resuelve en Plantilla. Los calendarios y precios conservan sus vigencias. Los motivos de ausencia nuevos se clasifican antes de completar la importación; guardar reglas no reescribe el histórico y una reimportación exacta conserva las decisiones individuales. Se utilizan las fórmulas y persistencia descritas en el [contrato de Ticket Restaurante](FUNCIONAMIENTO.md#8-ticket-restaurante).

## Procedimientos por fases

| Módulo y flujo actual | Cambio propuesto | Decisión y comprobación |
| --- | --- | --- |
| **Lotería** · Encargo, participantes, cobros, arqueos y cierre por ejercicio. | Mostrar la campaña activa, las actuaciones pendientes y los descuadres junto a los controles que los resuelven. | Conservar el cálculo de décimos e importes, la separación de caja física y otros cobros, y el histórico de arqueos. Revisar seguimiento antes del cierre. Los descuadres y pendientes se advierten y necesitan confirmación según el flujo vigente. Una campaña nueva exige confirmación. |
| **Teletrabajo** · Periodos y modalidades, solicitudes, revisión de requisitos y cobertura y Excel de Dirección. | Priorizar las solicitudes pendientes y sus incidencias. Mantener el periodo y modalidad al alternar entre revisión y consulta. | Conservar las fechas de referencia de antigüedad, los días martes a jueves, la dotación por puesto o grupo y la cobertura por día. La decisión administrativa sigue siendo explícita. El Excel conserva su alcance, columnas y resultados. |
| **Comité y Paritaria** · Sesión, puntos vinculados o propios, seguimiento y cierre. | Abrir la tarea o documentación vinculada desde el punto de origen y volver a la sesión sin rehacer la búsqueda. | Los órganos siguen teniendo sesiones e históricos propios. El cierre de una sesión conserva las tareas vinculadas y sus estados conforme a las reglas vigentes. |
| **Actas** · Registro, alegaciones, firma y cierre. | Presentar la documentación y la actuación pendiente desde el acta o la sesión de origen. | Se conserva el plazo de alegaciones y el estado de cada documento. Preparar un borrador de Outlook conserva el flujo vigente y muestra de forma inequívoca que el envío es una actuación separada. |
| **Coordinación** · Reuniones y puntos de Dirección, Otras áreas y Sindicatos, con referencias a Tareas cuando procede. | Reutilizar la reunión, el punto y la tarea seleccionados, con retorno al guion e histórico. | Se mantienen los tres ámbitos, los puntos manuales donde proceden y la deduplicación del guion de Dirección. El Excel representa la reunión y sus puntos. |
| **Actividades Externas** · Solicitud, propuesta o rechazo de RRLL, resolución del Comité y comunicación. | Mostrar el siguiente trámite y la información para preparar el borrador desde el mismo registro. | Distinguir propuesta, resolución, preparación del borrador y confirmación de envío. Conservar motivo, historial y Excel espejo. Si falla el espejo, el cambio confirmado en SQLite debe seguir registrado y el error visible. |
| **Especiales** · Selección de destinatarios, plantillas, preparación de Outlook y registro de comunicaciones. | Homogeneizar listado y formulario, y mantener visibles el destinatario y la plantilla seleccionados al preparar la comunicación. | La preparación de un borrador produce el documento esperado. Registrar el envío requiere la actuación prevista y conserva destinatarios e histórico. |

Las dependencias, reglas y fuentes de cada procedimiento están en los apartados correspondientes de [FUNCIONAMIENTO](FUNCIONAMIENTO.md). Las modificaciones visuales respetan las transiciones ya implementadas y presentan las decisiones con el mismo alcance de datos.

## Gestión y consulta de los demás módulos

| Módulo | Comportamiento que se conserva | Criterio para aceptar una mejora |
| --- | --- | --- |
| Plantilla y Tareas | Plantilla es el maestro de personas. Tareas conserva seguimientos, vínculos y borradores recuperables donde están disponibles. | Mantener ambos como referencias de tabla y editor. Las mejoras deben resolver una dificultad concreta. Las importaciones preservan altas, bajas lógicas, reactivaciones y campos propios. |
| Criterios RRLL y Licencias | Alta y seguimiento por registro, resoluciones, filtros, consulta histórica y documentos configurados. | Aclarar la próxima acción e identidad del registro. Crear un criterio vinculado conserva la tarea. Registrar una licencia conserva la diferencia entre solicitud, autorización y cierre. |
| Presupuestos | Simulación por ejercicio, comparación y selección de escenario. | Mostrar qué escenario se está consultando y cuál se eligió. Comparar y exportar conserva los datos operativos de Ticket Restaurante. |
| Sorteos y Vinculograma | Histórico de resultados y exclusiones en Sorteos. Vencimiento derivado y revocación trazable en Vinculograma. | Abrir el histórico conserva sus resultados. Mantener la confirmación de acciones que cambian exclusiones o vigencias. |
| Ayuda Escolar | Identificación de persona, recepción documental e histórico. | Mantener separado al remitente de la persona beneficiaria y evitar sobrescrituras de adjuntos. Conservar la revisión cuando la identificación automática no es suficiente. |
| Dashboard | Indicadores, vencimientos y accesos hacia registros de origen. | Un aviso lleva al registro correcto. La consulta en Inicio conserva la identidad y estado de origen. |
| Ajustes | Preferencias habituales, rutas compartidas y mantenimiento de SQLite, copias y actualizaciones. | Hacer visible el alcance de cada cambio y conservar las protecciones de conexión, restauración, locks y distribución. |

## Validación de cambios

- Ejercitar las pantallas con datos ficticios. Comparar resultados económicos, exportaciones e histórico con los mismos datos antes y después cuando el flujo los utilice.
- Verificar por separado el éxito, el fallo, el conflicto y el resultado incierto de un guardado. Los datos se dan por guardados cuando la persistencia los confirma. Ante un fallo, el formulario conserva los datos necesarios para recuperarse.
- Confirmar que la navegación protege los cambios pendientes. El aviso distingue los borradores recuperables de los que se perderían al salir.
- Comprobar el flujo completo mediante teclado y el comportamiento a los tamaños de pantalla y escalados indicados en el plan. Revisar estados vacíos, foco, etiquetas y orden de acciones.
- Probar la concurrencia con dos perfiles ficticios. Para aceptación de Windows validar por separado SMB, Outlook, políticas de antivirus y arranque del EXE en una base aislada. El procedimiento y los límites de las pruebas están en [VALIDATION](VALIDATION.md) y [el entorno de pruebas](ENTORNO-PRUEBAS-PARAMETROS.md).
