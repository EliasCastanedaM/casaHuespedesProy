# Aclaraciones de habitaciones y solicitudes especiales

Observaciones de la administración del 1 de diciembre de 2026. No se cambian tarifas, categorías, capacidades ni credenciales. Doble/king queda expresamente fuera de esta entrega.

## Ubicación y áreas compartidas

- Los pisos se consultan en el inventario activo (`rooms.floor_number`), por categoría. No se deducen a partir de números físicos: la Triple 407 está registrada en el segundo piso.
- Familiar 1: segundo piso, vista interior. Familiar 2: cuarto piso, vista al mar y acceso directo a la terraza compartida. La respuesta consulta la ficha actual; si falta el dato se comunica como pendiente.
- La Matrimonial Ejecutiva del primer piso es una unidad física. Saber que existe no demuestra que esté disponible en las fechas solicitadas.
- Terraza, cocina y salón son de uso compartido. El acceso directo desde Familiar 2 no convierte la terraza en privada.
- Los números físicos no se publican en respuestas al huésped. Sí se pueden informar los pisos y las características confirmadas.
- Una consulta informativa no modifica una reserva. Una preferencia afirmativa de piso se conserva al cotizar, aprobar y registrar. Si no se cumple, se ofrece explícitamente una alternativa con su piso real y se espera nueva aceptación; las ubicaciones desconocidas no se presentan como cumplimiento.

## Parejas y categorías de mayor capacidad

Una pareja puede elegir una Triple o Familiar. Se utilizan exclusivamente las tarifas por ocupación autorizadas y la disponibilidad local. Pedir más espacio permite explorar categorías de mayor capacidad; no se inventan metros cuadrados ni se garantiza mayor superficie.

Un precio especial o intermedio se guarda como solicitud pendiente de aprobación. No se aplica un descuento automático ni se calcula una nueva tarifa. La administración todavía debe definir una regla si desea automatizar esos importes.

## Grupos de 30–40 personas

La captura conserva la cantidad completa tanto en cifras como en expresiones como «cuarenta» o «treinta y cinco». Su límite técnico de solicitud es independiente de la capacidad de las habitaciones y no autoriza disponibilidad.

Se recogen fechas, composición del grupo, edades de menores, mascotas y distribución deseada. Se permite responder «sin preferencia». La modalidad por persona o por categoría se conserva cuando la pide el huésped; no se inventan importes. El equipo recibe esos datos en el resumen de la solicitud. Grupos y tarifas especiales siguen requiriendo gestión humana, sin registro automático de todo el grupo en una habitación.

## Validación y prueba del operador

Las pruebas de `ai-hotel-observations.test.js` reproducen respuestas y cambios de contexto en WhatsApp, Instagram y Facebook con inventario, proveedor y persistencia simulados. La prueba transaccional de piso comprueba que se revierta una asignación incompatible sin crear clientes, reservas ni correos.

Después de publicar, repetir con cuentas propias:

1. «¿En qué piso están las familiares?» y «¿La terraza de Familiar 2 es privada?».
2. Solicitar dos adultos en primer piso con fechas, consultar luego otra categoría y comprobar que la consulta no cambie la preferencia.
3. Pedir Familiar 2 para una pareja y luego solicitar un precio intermedio: debe requerir aprobación humana.
4. Solicitar 40 adultos por dos noches, indicar una distribución o «sin preferencia» y una cotización por persona: debe conservar 40 y no inventar un total.

Estas pruebas locales no equivalen a una conversación real con el modelo ni a una reserva real en las redes.

Verificación de datos reales, solo lectura: 13 unidades activas; una Matrimonial Ejecutiva en primer piso, Familiar 1 en segundo y Familiar 2 en cuarto. No se actualizó el catálogo ni se ejecutaron migraciones.

Resultado local: 771 pruebas del backend aprobadas, incluidas 25 pruebas nuevas de observaciones y una prueba transaccional nueva de piso. Ejecución con conexiones externas bloqueadas y persistencia/proveedor simulados.
