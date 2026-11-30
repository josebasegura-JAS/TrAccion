# F4 — Candidata TrAcción 1.3

## Versión y distribución

La línea pasa de 1.2 a 1.3; se conserva el contador técnico 254 para evitar reiniciar la numeración. La primera distribución oficial incrementará el contador con el procedimiento existente. No se crea etiqueta, manifiesto de actualización ni publicación desde esta rama.

`electron/startup.ts` activa el motor aislado para todo ejecutable empaquetado antes de importar main. El portable experimental contiene un marcador interno y rechaza el entorno producción; renombrar el archivo no cambia esa restricción. El workflow experimental comprueba el informe de arranque (engine=isolated, environment=test), interfaz visible e identidad de la base temporal. Todavía debe ejecutarse para la candidata 1.3.

## Seguridad

F4.1 actualizó las dependencias vulnerables mediante overrides; verificar el informe vigente de producción antes de distribuir. glob 7.2.3 también es transitiva de producción. Tar 6.2.1 figura como dependencia de desarrollo. Los avisos de obsolescencia no equivalen a un informe de vulnerabilidades vigente. No se cambia ninguna dependencia sin evidencia actual y pruebas de compatibilidad.

La lane calidad ejecuta npm audit --omit=dev --json --audit-level=low, conserva el informe y distingue una consulta inválida de un resultado con vulnerabilidades. La distribución oficial exige una nueva consulta válida y bloquea altas/críticas. Las moderadas y bajas requieren revisión humana antes de aprobar la publicación. El informe de PR es informativo respecto a las vulnerabilidades, no respecto a un fallo de consulta. No ejecutar npm audit fix --force. El registro de npm recibe metadatos de dependencias, no bases RRLL.

## Aceptación

1. Revisar informe npm de F4 y corregir hallazgos justificados; si hay altas/críticas, no publicar.
2. CI completa sin fallos; comparar 2308 pruebas Vitest y 13 E2E de G5 (CI #1175), más las nuevas regresiones G6.
3. Generar portable experimental desde refactor/sqlite-engine-isolation y comprobar el diagnóstico del arranque empaquetado.
4. Probar sobre copia de datos de PRUEBAS: dos usuarios, desconexión durante edición/guardado, recuperación, exportaciones, backups e integridad, jornada completa.
5. Verificar Word y Outlook reales en un entorno controlado: Ayuda escolar no utiliza Outlook COM en PRUEBAS por diseño.
6. Conservar EXE anterior, copia verificada de la base y procedimiento de restauración; comprobar compatibilidad de esquema antes de volver a una versión anterior.
7. Solo tras aceptación explícita, integrar en main y distribuir. No eliminar el motor histórico hasta validar el nuevo.

Pendientes: revisión del informe JSON npm de la candidata definitiva, smoke empaquetado de 1.3 y pruebas SMB reales. No declarar seguridad o publicación completadas hasta disponer de evidencia.
