# Revista PDF automática (WhatsApp, Instagram y Facebook)

Función opt-in, independiente de reservas, precios, pagos y flujo de disponibilidad. Los tres canales envían el mismo PDF nativo. El interruptor existente WHATSAPP_BROCHURE_ENABLED sigue siendo el interruptor maestro; INSTAGRAM_BROCHURE_ENABLED=false o FACEBOOK_BROCHURE_ENABLED=false desactiva únicamente ese canal.

## Publicación del archivo aprobado
1. En esta misma rama, subir el archivo original adjunto por el responsable (13 páginas, V8) como `frontend/public/material/casa-huespedes-pimentel-revista-v8.pdf`. No sustituirlo por otro PDF.
2. Tras desplegar el frontend, verificar que `https://casahuespedespimentel.com/material/casa-huespedes-pimentel-revista-v8.pdf` (o la URL HTTPS de producción correspondiente) devuelva 200, MIME application/pdf y el archivo correcto, sin autenticación ni HTML. Confirmar previamente con administración la diferencia de dirección 233/237 que el documento señala.
3. En el backend de Render configurar `WHATSAPP_BROCHURE_URL` con la URL verificada. Mantener `WHATSAPP_BROCHURE_ENABLED=false` hasta completar las pruebas y aprobar activación; cambiar a true para activar. El archivo tiene aproximadamente 13.8 MB.
4. No es necesaria una plantilla para el envío contextual dentro de la ventana de servicio; no se envía a contactos por iniciativa del sistema. Verificar las condiciones de facturación vigentes con Meta.

## Comportamiento
- Saludo inicial o consulta comercial inicial: bienvenida del asistente (más respuesta a la consulta, si corresponde), seguida del PDF nativo. En consultas directas, la sesión se reinicia tras 24 horas sin mensajes entrantes.
- Cada saludo independiente que activa la bienvenida del asistente también activa el PDF, sin tiempo mínimo de espera. Las consultas de servicios durante una sesión activa no reenvían la revista. La deduplicación conserva un máximo de un PDF por mensaje entrante. Si pide expresamente la revista, folleto, catálogo o PDF, se envía de nuevo, incluso durante la misma conversación. Cada mensaje entrante distinto puede generar como máximo un envío; los webhooks duplicados no reenvían el archivo.
- No enviar durante atención humana, en canales no compatibles o cuando no se confirme cuenta destino y antigüedad del mensaje. Instagram utiliza graph.instagram.com y Messenger graph.facebook.com. Los envíos sociales utilizan adjunto type=file; una aceptación incierta no se reintenta ni se convierte en enlace automáticamente. La recuperación sin metadatos del emisor no reenvía documentos.
- El historial existente registra la solicitud, aceptación y estados de Meta; una aceptación no equivale a entrega.
- No reintentar una aceptación incierta. Un fallo del PDF no repite la respuesta de texto.
- Apagar cambiando WHATSAPP_BROCHURE_ENABLED=false. No se modifica la base de datos ni se añade servicio de pago.

## Pruebas
`cd backend && node --test test/whatsapp-brochure.test.js`
Ejecutar también la suite completa del backend. Probar desde el número del responsable en entorno autorizado: saludo, consulta comercial, segundo mensaje, solicitud explícita, handoff, Instagram/Facebook (PDF nativo, cuenta correcta, saludo repetido, ventana de servicio, deduplicación y error de adjunto), documento abierto y entrega confirmada en el webhook. No realizar envíos a huéspedes reales durante QA.

Control inicial mediante variable de entorno; el interruptor del panel administrativo queda pendiente.
