
# CHP Reservas — borrador de fase 1
Base: a5f81d7. Auditoría de solo lectura 16/12/2026: 13 habitaciones activas, 0 pares de reservas incompatibles en los estados de ocupación. El esquema real exige teléfono; la propuesta permite NULL sin datos inventados. El motor existente usa pg_advisory_xact_lock(481516, room_id); las reservas manuales lo comparten. No se modificó producción.
## Alcance de este PR
- Ruta protegida /gestion, formulario manual responsive y consulta real de disponibilidad.
- Escritura transaccional en bookings, con referencia externa, datos de pago manuales y auditoría de creación. Sin correos ni enlaces de pago.
- API manual apagada por defecto (CHP_MANUAL_BOOKINGS=true únicamente tras aprobar y aplicar la propuesta en una BD aislada).
- Contrato de capacidades y adaptador simulado. Sin conexiones externas.
## Bloqueadores y siguiente fase
- No activar antes de probar la propuesta SQL en una base aislada. Validar compatibilidad de customers.phone NULL y de informes de pago.
- El bloqueo de mantenimiento actual no comparte la transacción; falta integrar todos los escritores, reactivaciones, modificaciones y extensiones con la misma garantía. Evaluar restricción de exclusión PostgreSQL y conflictos históricos.
- El contrato de integración aún no tiene persistencia de mapeos, eventos ni reconciliación; iCal no implica información completa de huésped. No conectar canales reales.
- Validar políticas de edades/camas, precios definitivos y flujo de pagos/retenciones de la web; no activar nuevas reservas públicas sin aprobación.
- Pendientes: PWA, inicio de sesión orientado a /gestion, calendario móvil, cambio/cancelación con auditoría, conversión de solicitudes, control de pagos en listados, roles de operador, pruebas reales de concurrencia y accesibilidad. Los enlaces a paneles existentes no completan estas funciones.
- Pruebas de este commit: validaciones puras y contrato simulado; CI debe ejecutar suites existentes. No se han hecho reservas reales.
## Recuperación
Mantener flag desactivado. Revertir commit antes de desplegar; si hay datos creados, no eliminar columnas ni volver a NOT NULL sin inventario y plan de conservación. No aplicar SQL de propuesta en producción sin aprobación.
