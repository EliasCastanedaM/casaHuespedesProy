# Comparación de diferencias y pausa de la conversación

La revisión del intercambio real mostró dos problemas distintos: la comparación enumeraba tres categorías y capacidades en lugar de explicar las diferencias de las dos opciones consultadas; al despedirse con «Gracias lo pensaré», el huésped recibía preguntas de cambios y otra cotización.

## Respuesta de comparación

Se comparan únicamente las categorías nombradas. La referencia «familiar» se resuelve con las opciones cotizadas cuando solo una de ellas es familiar. Si hay dos posibles y no hay una referencia inequívoca, se pregunta cuál desea comparar. Una mención explícita de Familiar 2 se respeta aunque antes se mostrara Familiar 1.

La comparación utiliza la cantidad y el tamaño de las camas del catálogo vigente. Cuando hay varios tipos, incluye el total para facilitar la lectura. La capacidad se añade cuando el huésped la consulta o compara distribuciones entre varias habitaciones. No se repiten características comunes ni se añaden servicios, precios, enlaces o preguntas de reserva.

El piso y la vista se comparan cuando las descripciones de todas las categorías seleccionadas contienen datos confirmados y distintos. Una descripción con varias vistas se presenta como variación según la habitación, sin divulgar unidades ni prometer una vista para toda la categoría. La ausencia de un dato no se interpreta como ausencia de esa característica.

Ejemplo con los datos actuales:

> La diferencia está en las camas:
> Triple - 3 Camas: 3 camas de 1½ plazas.
> Familiar 1: 5 camas: 2 de 2 plazas y 3 de 1½ plazas.

El catálogo no contiene un campo de medidas verificadas de las habitaciones. Ante una consulta de tamaño de habitación, se informa que no hay medidas confirmadas, conservando la comparación de camas disponible. Un dato de camas desconocido no se transforma en igualdad ni en una diferencia inventada.

## Pausa y cierre

Los mensajes completos de cortesía o pausa, como «Gracias lo pensaré», «No está bien por ahora» y «Nada estoy bien», se resuelven antes de llamar al intérprete. El borrador pasa a consulta sin una oferta de reserva activa. Se conservan fechas, huéspedes y la cotización de referencia; se eliminan preguntas y consentimientos pendientes. No se consulta inventario, no se vuelve a cotizar y no se pide indicar cambios.

Esta regla no cancela reservas registradas ni revoca la atención humana solicitada. Tampoco oculta preguntas o instrucciones adicionales en el mismo mensaje. Un «no gracias» que responde a una pregunta pendiente sobre alternativas sigue resolviendo esa pregunta. Una petición explícita puede retomar los datos del borrador y generar una oferta nueva.

## Verificación

Las pruebas cubren el formato breve, resolución por contexto, nombres explícitos, ambigüedad, datos iguales o faltantes, tamaño no confirmado e idioma. También reproducen la secuencia real de comparación, alternativa económica y tres mensajes de cierre mediante `processMetaMessage` en Instagram, WhatsApp y Facebook con persistencia y transporte simulados.

La prueba del prompt de generación abierta utiliza una consulta sobre el hospedaje: un agradecimiento ya no necesita generar una respuesta mediante el modelo. Las pruebas previas de comparación se adaptan para exigir solo las categorías relevantes.

No se modifican tarifas, recargos, capacidades, inventario ni descripciones de camas. La tanda privada del modelo configurado se fija al commit publicado y mantiene el aislamiento existente, sin enviar mensajes de Meta ni crear reservas.
