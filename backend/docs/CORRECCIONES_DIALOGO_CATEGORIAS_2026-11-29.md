# Correcciones de diálogo de categorías

La secuencia de interés por una Familiar, objeción de precio y confirmación corta debe conservar la categoría de la pregunta. La comparación Triple/Familiar debe responder sobre habitaciones sin añadir una respuesta de servicios inexistentes.

## Comportamiento

- Una pregunta de elección o de alternativas guarda categoría, intención, condiciones y vencimiento de diez minutos en `pending_quote_choice`. Una respuesta breve resuelve esa pregunta; no acepta una reserva.
- «Me interesa la familiar pero es muy cara» pregunta si desea una alternativa más económica. Un «no» permite confirmar la Familiar; un «sí» muestra alternativas con los precios del cálculo vigente.
- La selección explícita se recalcula sobre inventario real. Si no puede cotizarse esa categoría, pide permiso antes de consultar otra; también al intentar aceptar una oferta que perdió disponibilidad.
- Una confirmación vencida, con condiciones cambiadas o posterior a otra pregunta no selecciona ni acepta. Una nueva solicitud invalida la aclaración pendiente.
- Una comparación de categorías no genera una consulta de servicios, aunque el plan semántico sugiera ese tema. Las consultas reales y mixtas de servicios siguen funcionando.
- La aceptación no repite el aviso de procesamiento; continúa verificando inventario e importes. Un cambio del importe requiere nueva aceptación.

## Cobertura y límites

`ai-client-feedback.test.js` reproduce la secuencia mediante `generateAiReply` para Instagram, WhatsApp y Facebook, con base de datos y proveedor simulados. Cubre alternativas, elección directa, cambio de categoría, pérdida de disponibilidad, cambio de importe, vencimiento, interrupciones, ambigüedad y confirmaciones en inglés. El test existente de pérdida de vista/categoría ahora exige permiso para ofrecer otra categoría y una aceptación posterior.

Las pruebas locales no envían mensajes, no crean reservas ni pagos, no acceden al modelo real ni modifican datos productivos. La validación manual de entrega y respuesta en las redes queda pendiente con la cuenta de prueba del propietario.

No se modifican tarifas, recargos, capacidad ni descripciones de camas. El cálculo comercial existente continúa siendo la fuente de importes.
