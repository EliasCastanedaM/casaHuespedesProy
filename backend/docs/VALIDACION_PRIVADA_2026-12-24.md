# Casa Huéspedes Pimentel · validación privada del 24 de diciembre de 2026

Borrador aislado, sin autorización de publicación. Base de comparación en main `570645d`. El PDF de definiciones del MVP del 2 de diciembre guía la revisión. El dueño conserva el control de los precios.

## Condiciones de prueba

- Mantener activado Manual para todos. La única autorización para IA es la acción individual del panel posterior al último cambio general. El borrador bloquea IA general, y web y TikTok permanecen silenciosos porque el panel aún no permite identificarlos. No se ejecutan reenvíos de turnos anteriores al permiso.
- Una respuesta del personal devuelve el chat a manual. La confirmación de una gestión por el operador no concede permiso nuevo para IA. El aviso de traspaso solicitado en un turno autorizado puede cerrar ese turno.
- No enviar mensajes a clientes, ni publicar la rama. La siguiente prueba de transporte necesita un entorno aislado y el número autorizado por Elias. El identificador de la prueba privada del modelo no es una cuenta de WhatsApp.
- La versión en producción conserva el comportamiento anterior hasta un despliegue autorizado. El valor manual en la base no demuestra por sí solo que el endpoint directo de la versión anterior esté bloqueado.

## Fuentes y decisiones que revisar con el dueño

La rama usa la tarifa completa de `room_categories` para el catálogo y la tabla explícita `room_category_occupancy_rates` para la ocupación conocida. Nunca resta importes automáticamente. La Triple completa en el maestro cuesta S/ 210 frente a S/ 190 en el catálogo anterior. El precio por ocupación debe ratificarse antes de publicar. No se activa el tarifario alternativo de noviembre.

Se usa como referencia la temporada web del 26/12/2026 al 15/03/2027 inclusive, noche por noche y sin cobrar el día de salida. Validar con el dueño la aplicación en otros canales y los suplementos durante la temporada. No se editan precios, disponibilidad ni reservas.

Las reglas verificadas de Supabase dan tarifa adulta desde los 9 años. Los menores de 5 a 8 años suman S/ 20 por noche y los de 0 a 4 no pagan suplemento con camas existentes. Se mantiene la edad y el número real de personas. Compartir cama con menores de cinco años requiere aceptación. Sin respuesta se puede mostrar una alternativa condicionada. Una mascota suma S/ 20 por noche con admisión pendiente de autorización.

Se proponen combinaciones con al menos un adulto por cuarto. Se respeta la capacidad por ocupación y las camas declaradas. Se prioriza la preferencia compatible, luego menos habitaciones y el precio. La búsqueda conserva hasta tres variantes por distribución parcial y explora grupos de edades ordenadas. No demuestra que se hayan probado todas las distribuciones posibles. El orden y las exclusiones necesitan aprobación del dueño. Los ejemplos de más de 8 personas o más de 5 noches siguen sin activarse. La regla verificada de grupos desde 8 permite evaluar tarifas especiales sin descuento automático.

## Diez ejemplos para decidir la oferta

Referencia web en soles, dos noches del 26 al 28 de diciembre de 2026. Las edades son ejemplos de prueba. Las opciones son provisionales. No se consultó inventario.

| Adultos | Edades de los menores | Primera opción | Alternativa |
|---|---|---|---|
| 2 | — | Matrimonial 320 | Doble 400 |
| 2 | Bebé | Triple 480 | Matrimonial 320 si comparten |
| 2 | 7 | Triple 520 | Familiar 1 600 |
| 2 | 7 y bebé | Familiar 1 600 | Triple 520 si comparten |
| 3 | — | Triple 480 | Familiar 1 560 |
| 2 | 5 y 9 | Familiar 1 600 | Familiar 2 600 |
| 4 | — | Familiar 1 560 | Familiar 2 560 |
| 3 | 4 y 10 | Familiar 1 560 | Familiar 2 560 |
| 4 | 7 y 11 | Matrimonial + Familiar 1 920 | Matrimonial + Familiar 2 920 |
| 6 | 7 y 11 | Triple + Familiar 1 1080 | Triple + Familiar 2 1080 |

## Cobertura y pendientes

Ejecutar desde backend con `node --test test/guest-validation.test.js`. Se incluyen 300 comprobaciones por componente y 300 diálogos de tres turnos. Los diálogos cruzan los diez grupos con cinco rangos de fechas y seis preferencias. Simulan la extracción estructurada del modelo y los datos del catálogo. La ruta de consulta, el cálculo y la presentación son los del código de la rama. Se verifica el cambio a dos adultos sin hijos ni mascotas en el tercer turno. Los resultados no acreditan la interpretación libre del modelo.

Antes de publicar, repetir con el modelo real sobre esta rama en un entorno aislado, comprobar las decisiones comerciales y verificar desde el número de prueba el traspaso, los correos a un buzón de prueba, PDF, fotos, latencia y el silencio en otros canales. No usar la bandeja de huéspedes para esas verificaciones.
