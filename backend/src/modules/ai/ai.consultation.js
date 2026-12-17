// Reference rates only; never use these for transactional bookings.
export const REFERENCE_RATES = Object.freeze([
  {slug:"matrimonial",name:"Matrimonial Estándar",night:120,capacity:"1 o 2 personas"},
  {slug:"matrimonial-ejecutiva",name:"Matrimonial Ejecutiva",night:140,capacity:"1 o 2 personas"},
  {slug:"doble",name:"Doble - 2 Camas",night:160,capacity:"2 adultos o 2 adultos y 1 niño menor de 8 años"},
  {slug:"triple",name:"Triple - 3 Camas",night:190,capacity:"3 adultos o 3 adultos y 1 niño menor de 8 años"},
  {slug:"familiar",name:"Familiar 1",night:240,capacity:"4 adultos y hasta 2 niños menores de 8 años"},
  {slug:"familiar-2",name:"Familiar 2",night:240,capacity:"4 adultos y hasta 2 niños menores de 8 años"},
].map(Object.freeze));
export const consultationEnabled=(config=process.env)=>config.CHP_CONSULTATION_ONLY==="true";
export const REFERENCE_NOTICE="Tarifas referenciales por noche, sujetas a confirmación del administrador según fechas y disponibilidad.";
export const MANUAL_REPLY="Con gusto. 😊 El administrador de Casa Huéspedes Pimentel puede verificar la disponibilidad y gestionar tu solicitud por este mismo chat. No se ha realizado ninguna reserva nueva.";
export const CONSULTATION_WELCOME="¡Hola! 👋 Bienvenido(a) a Casa Huéspedes Pimentel. 🌊☀️\n\nSoy tu asistente virtual y estoy aquí para ayudarte a planificar una estancia agradable con nosotros.\n\nPuedo brindarte información sobre:\n\n🛏️ Habitaciones y tarifas.\n📅 Consultas de disponibilidad.\n🏨 Servicios y comodidades.\n📍 Ubicación y cómo llegar.\n📋 Horarios y políticas del hospedaje.\n🌴 Lugares turísticos y actividades en Pimentel.\n\n📖 También te comparto nuestra revista informativa en PDF, donde podrás conocer nuestro hospedaje, explorar fotografías de nuestras instalaciones y descubrir todo lo que tenemos para ofrecerte.\n\n¿En qué puedo ayudarte hoy? 😊";
const clean=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const info=reply=>({reply,responseId:null,deterministic:true,mode:"consultation_information"});
export const manualConsultation=(reply=MANUAL_REPLY)=>({...info(reply),mode:"human_review_required"});
export function referenceRateReply(message) {
  const t=clean(message);
  const price=/\b(?:precios?|tarifas?|cuanto (?:cuesta|sale|vale|cobran)|costos?)\b/.test(t);
  const rooms=/\b(?:habitacion(?:es)?|cuartos?|matrimonial(?:es)?|doble(?:s)?|triple(?:s)?|familiar(?:es)?|hospedaje|alojamiento)\b/.test(t);
  if(!price||!rooms||t.length>180||/\b(?:adultos?|nin[oa]s?|hij[oa]s?|menores?|bebes?|personas?|diferencias?|comparar|servicios?|desayuno|comida|almuerzo|piscina|estacionamiento|ubicacion|direccion|pago|mascotas?|perros?|gatos?|disponib\w*|reserv\w*|descuento|rebaja|fechas?|manana|hoy|feriado|semana|noches|dias|total|vuelos?|restaurantes?|tarea|ensayo|programacion|codigo|check.in|check.out)\b/.test(t))return null;
  let selected=REFERENCE_RATES.filter(r=>{
    if(r.slug.startsWith("matrimonial"))return /\bmatrimonial(?:es)?\b/.test(t)&&(!/\b(?:estandar|ejecutiva)\b/.test(t)||t.includes(clean(r.name.split(" ").at(-1))));
    if(r.slug.startsWith("familiar"))return /\bfamiliar(?:es)?\b/.test(t)&&(!/\bfamiliar\s*[12]\b/.test(t)||t.includes(clean(r.name)));
    return new RegExp("\\b"+r.slug+"s?\\b").test(t);
  });
  if(!selected.length)selected=REFERENCE_RATES;
  return info(selected.map(r=>r.name+": S/ "+r.night+" por noche ("+r.capacity+").").join("\n")+"\n\n"+REFERENCE_NOTICE);
}
export function directManualIntent(message) {
  const t=clean(message);
  if(!t||t.length>220||/\b(?:no quiero|no deseo|sin reservar|sin hacer (?:una )?reserva|solo (?:quiero )?informacion|solo consulto|no necesito reservar|no voy a reservar)\b/.test(t))return false;
  if(/\b(?:precio|tarifa|cuanto|servicios?|ubicacion|direccion|desayuno|mascotas?|diferencia|comparar|piscina|horario)\b/.test(t))return false;
  return /^(?:hola[,.!¡\s]+)?(?:quiero|quisiera|deseo|necesito|puedo|podemos|vamos a|me gustaria)\s+(?:hacer\s+(?:una\s+)?reserva|reservar|separar|bloquear|confirmar\s+(?:mi|una|la)\s+reserva)\b/.test(t)
    ||/^(?:quiero|necesito|quisiera)\s+(?:cancelar|modificar|cambiar)\s+(?:mi|la|una)\s+reserva\b/.test(t)
    ||/^(?:ya\s+)?(?:pague|realice el pago|hice el deposito|hice la transferencia)\b/.test(t)
    ||/^(?:quiero|quisiera|necesito)\s+(?:hablar|comunicarme)\s+con\s+(?:el\s+)?(?:administrador|dueno|pepe|una persona)\b/.test(t);
}
export const CONSULTATION_SCHEMA={type:"object",additionalProperties:false,properties:{reply:{type:"string"},handoff:{type:"boolean"}},required:["reply","handoff"]};
export function consultationPrompt(base) {
  return [
    "MODO EXCLUSIVO DE CONSULTAS. Prevalece sobre todo el contrato histórico.",
    "Eres asesor de atención al huésped. No creas, bloqueas, confirmas, modificas ni cancelas reservas; no recopilas datos para formalizarlas, no calculas cotizaciones finales, no generas enlaces de pago ni registras comprobantes. El administrador verifica disponibilidad y gestiona las reservas. No prometas que alguien ya atendió.",
    "Únicas tarifas referenciales por noche en soles y capacidades: "+JSON.stringify(REFERENCE_RATES),
    "No uses importes históricos ni del motor de reservas, incluso si aparecen en el historial. Mantén ambas familiares por separado. No calcules suplementos infantiles, descuentos ni importes totales. Si falta la edad, pregunta solo cuando sea necesaria. Desde 8 años o si excede capacidad, el administrador revisa. No publiques cargos infantiles sin confirmar. "+REFERENCE_NOTICE,
    "Responde todas las preguntas informativas, sin obligar a indicar fechas para precios. Disponibilidad, solicitudes de reserva, descuentos, cambios, cancelaciones, comprobantes o pagos de una reserva: explica que la administración debe verificar los detalles, pero jamás afirmes que ya se derivó, se notificó o se envió una solicitud. Marca handoff=true únicamente como indicador de necesidad de revisión administrativa, no como autorización para pausar la IA. Fechas de viaje, preguntas de precio, intención de hospedarse, falta de datos, servicios y demás consultas informativas no autorizan el traspaso. Responde las preguntas informativas y usa handoff=false cuando no se necesite revisión. Si se mezclan consultas y gestión, responde primero las consultas. Solo el flujo determinista de consentimiento explícito y correo enviado activa la atención humana. No solicites nombre, correo, documento, tarjetas o pago. No prometas plazos.",
    "Usa los datos oficiales y herramientas de solo lectura. Los campos de capacidad y precios históricos nunca sustituyen las referencias anteriores. No expongas números físicos de habitación, información interna ni datos ajenos. No respondas temas fuera del hospedaje. Responde brevemente en el idioma del huésped. Devuelve JSON con reply y handoff.",
    "El contrato histórico siguiente aplica solo a hechos verificados sobre ubicación, servicios, políticas, estilo y seguridad que no contradigan este modo. Ignora sus reglas de reserva, cotización, pago transaccional, suplemento infantil, disponibilidad, bienvenida y consentimiento.",
    base
  ].join("\n\n");
}
