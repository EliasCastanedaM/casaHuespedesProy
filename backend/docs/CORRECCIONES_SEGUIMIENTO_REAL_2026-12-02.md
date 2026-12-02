# Seguimiento de habitaciones y resumen de estadía

La prueba real en Instagram reveló cuatro variantes que la tanda anterior no cubría:

1. «Qué habitaciones tienen» devolvía solo un enlace.
2. «¿Y qué diferencia hay entre sus camas?» no resolvía las dos familiares de la respuesta inmediatamente anterior.
3. «No tenemos preferencia. Queremos una cotización por persona» podía interpretarse como una distribución pendiente y repetir la pregunta.
4. «¿Cuántas personas somos y para qué fechas?» se desviaba al catálogo de servicios, aunque el contexto conservaba 40 adultos y las fechas correctas.

## Cambios

- Las consultas de categorías y camas se contestan desde el catálogo vigente. Las fotos, videos y enlaces explícitos mantienen la página oficial. No se muestran tarifas ni números físicos en el listado informativo.
- Las comparaciones referenciales usan solo la última respuesta del mismo chat. No se recuperan categorías desde conversaciones, temas anteriores o un catálogo ambiguo. Una pregunta exclusivamente sobre camas no añade pisos, vistas ni servicios.
- La ausencia explícita de preferencia es una respuesta completa y acotada del paso de distribución. Se conserva la modalidad por persona o categoría y se pasa a revisión humana, sin inventar precios. No se anula una ambigüedad distinta ni se interpreta una pregunta como confirmación.
- Los resúmenes de personas/fechas leen los campos confirmados de la solicitud vigente antes de la clasificación de servicios. No alteran el borrador ni aceptan una propuesta de fechas pendiente. Las preguntas compuestas con otros temas siguen pasando por el planificador.

## Validación

`test/fixtures/guest-feedback-20261202.js` conserva las 16 preguntas observadas desde la consulta de categorías, sin identificadores personales. `ai-feedback-followups.test.js` reproduce toda la secuencia en cada una de las tres redes y comprueba catálogo, camas, pisos, cotizaciones existentes, elección de Familiar 2, solicitud de precio especial, grupo de 30, ausencia de preferencia, corrección a 40 y resumen final. Incluye pruebas de referencias ambiguas, respuestas del intérprete que intentan repetir la pregunta y ausencia de datos confirmados.

Resultado local: 777 pruebas aprobadas con red externa bloqueada. Las escrituras de clientes, reservas y pagos están prohibidas en la regresión. No se cambian tarifas, inventario, reglas de doble/king ni configuración de cuentas.

La validación posterior usa la cola privada contra el SHA publicado. Las conversaciones de QA permanecen en memoria, no usan destinatarios reales y no crean reservas ni envían mensajes a redes. La tanda privada no verifica la entrega por los transportes sociales.
