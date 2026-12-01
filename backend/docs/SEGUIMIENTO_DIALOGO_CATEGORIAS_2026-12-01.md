# Seguimiento de elección de categorías

La revisión de una conversación posterior al cambio anterior mostró que elegir Familiar sí conservaba la categoría, pero todavía enviaba el aviso de cálculo una segunda vez. La validación anterior no comprobaba la cantidad de mensajes de entrega durante la elección.

## Correcciones

- El aviso de cálculo queda limitado a la primera cotización. Elegir una categoría, consultar alternativas y aceptar siguen releyendo inventario y tarifas sin repetir ese aviso.
- Una respuesta inequívoca como «Familiar» resuelve la opción ya mostrada por código, sin depender de una extracción del modelo.
- «Me interesa la familiar pero es muy cara?» conserva la objeción aunque tenga signo de pregunta. Mostrar una alternativa no acepta reservarla.
- Cuando se ofrecen dos familiares, una referencia genérica solicita precisar cuál. No selecciona por defecto la Doble ni una de las familiares.
- Las preguntas de elección enviadas por una versión que no guardaba `pending_quote_choice` pueden recuperar su categoría desde la última pregunta exacta del asistente, con fecha comprobada y antigüedad máxima de diez minutos. Una pregunta antigua, sin fecha o interrumpida exige aclaración.
- Las comparaciones con «la habitación familiar» y «las familiares» no activan servicios desconocidos. Se descartan también planes que clasifican solo «la familiar» como servicio dentro de una comparación. Las consultas reales de servicios se mantienen.

## Evidencia y límites

La suite añade doce casos: entrega de selección y aceptación en los tres canales; comparación y objeción con historial persistido en los tres canales; recuperación de preguntas anteriores en los tres canales; plurales, preguntas antiguas/interrupciones y ambigüedad.

Al ejecutar las pruebas ampliadas contra la versión anterior (`54f3d1f`), pasan los doce casos previos y fallan los doce nuevos. Con la corrección pasan 728/728 pruebas del backend. Las pruebas usan `processMetaMessage` y el asesor real con persistencia, proveedor y transporte simulados. En Instagram se comprueba también la parte adicional del botón de habitaciones; no se confunde ese botón con una respuesta duplicada.

La validación privada con el modelo configurado se ejecuta por la cola existente, fijada al commit publicado, con conversaciones aisladas y fuentes del hotel de solo lectura. Esa prueba no equivale a recepción en las aplicaciones de Meta. La comprobación final con la cuenta del propietario sigue siendo una prueba distinta.

No se cambian precios, recargos, capacidades ni descripciones de camas. No se modifican conversaciones reales ni reservas para realizar estas pruebas.

El control de dependencias de GitHub detectó una vulnerabilidad crítica en `cross-spawn` 7.0.6, dependencia de desarrollo del panel. El archivo de bloqueo se actualiza únicamente a la versión compatible 7.1.2. No cambia el código del panel ni se desactiva el control de seguridad.
