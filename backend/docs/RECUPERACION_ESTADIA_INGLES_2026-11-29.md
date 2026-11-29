# Recuperación de datos explícitos tras una extracción rechazada

## Motivo

La publicación del PR #108 se probó con el modelo configurado en tres conversaciones
sintéticas separadas. Instagram y Facebook conservaron las fechas y respondieron en
inglés. En WhatsApp se rechazaron dos extracciones consecutivas, se respondió con una
aclaración en español y las fechas no quedaron guardadas. El estado `completed` de la
corrida no significaba que se hubieran cumplido los criterios de calidad.

Se revirtió la publicación al código anterior mediante el commit
`9292bde8c2de3032da90d3f806466615e4db33de`. La extracción cruda no se registra en el
ejecutor actual; no se atribuye el rechazo a un campo concreto sin esa evidencia.

## Corrección adicional

Se conservan los cambios de idioma, reconocimiento de consultas y presupuesto de QA.
Además, cuando el intérprete falla o sus dos extracciones no pasan la validación,
se admite una recuperación literal muy acotada:

- Pregunta completa de disponibilidad en inglés, con adultos explícitos.
- Dos fechas con nombres de mes y año compartido explícito.
- Tipos, cantidad de adultos, días del calendario y orden del rango validados por
  el mismo validador de solicitudes. Las fechas pasadas y estadías largas conservan
  las barreras posteriores del motor de reserva.
- No se copian valores de la salida rechazada del modelo. No se infieren niños,
  mascotas, categoría, importes, consentimiento ni aprobación humana.
- El patrón está anclado al mensaje completo. Preguntas hipotéticas, negativas,
  instrucciones añadidas, año ausente, meses desconocidos y cantidades ambiguas
  quedan fuera de esta recuperación; no se adivinan los datos.

Un mensaje como `Do you have a room for two adults from December 10 to December 12,
2026?` puede así conservar adultos y fechas aunque falle el proveedor. Eso permite
preguntar por los datos que faltan sin crear una reserva ni afirmar disponibilidad.
La aclaración genérica después de una salida rechazada respeta el idioma inglés
detectado, sin confiar en un idioma que provenga de la extracción inválida.

## Pruebas

Se añaden cinco pruebas a las del PR #108: rechazo doble en cada uno de los tres
canales, fallo del proveedor y límites de la recuperación literal. La batería completa
local pasa 700 pruebas en Node 22.23.5, con dobles de proveedor, sin credenciales y con
red externa bloqueada. Esto no sustituye la evaluación real posterior al despliegue.

No se cambian precios, reglas comerciales, base de datos, transportes Meta ni panel.
Las pruebas reales se ejecutan en la cola privada, fijadas al SHA desplegado, sin enviar
mensajes de prueba a clientes ni persistir conversaciones ficticias como conversaciones reales.
