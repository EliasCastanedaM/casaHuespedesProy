import { WEB_SEASON } from "../rooms/webSeasonPricing.js";
// Reference rates only; never use these for transactional bookings.
export const REFERENCE_RATES = Object.freeze([
  {slug:"matrimonial",name:"Matrimonial Estándar",night:120,capacity:"1 o 2 personas"},
  {slug:"matrimonial-ejecutiva",name:"Matrimonial Ejecutiva",night:140,capacity:"1 o 2 personas"},
  {slug:"doble",name:"Doble - 2 Camas",night:160,capacity:"2 adultos o 2 adultos y 1 niño menor de 8 años"},
  {slug:"triple",name:"Triple - 3 Camas",night:190,capacity:"3 adultos o 3 adultos y 1 niño menor de 8 años"},
  {slug:"familiar",name:"Familiar 1",night:240,capacity:"4 adultos y hasta 2 niños menores de 8 años"},
  {slug:"familiar-2",name:"Familiar 2",night:240,capacity:"4 adultos y hasta 2 niños menores de 8 años"},
].map(Object.freeze));
export const consultationEnabled=(config=process.env)=>
  config.NODE_ENV==="production" || config.RENDER==="true" || config.CHP_CONSULTATION_ONLY==="true";
export const REFERENCE_NOTICE="Tarifas referenciales por noche, sujetas a confirmación del administrador según fechas y disponibilidad.";
export const MANUAL_REPLY="Con gusto. 😊 El administrador de Casa Huéspedes Pimentel puede verificar la disponibilidad y gestionar tu solicitud por este mismo chat. No se ha realizado ninguna reserva nueva.";
export const CONSULTATION_WELCOME="¡Hola! 👋 Bienvenido(a) a Casa Huéspedes Pimentel. 🌊☀️\n\nSoy tu asistente virtual y estoy aquí para ayudarte a planificar una estancia agradable con nosotros.\n\nPuedo brindarte información sobre:\n\n🛏️ Habitaciones y tarifas.\n📅 Consultas de disponibilidad.\n🏨 Servicios y comodidades.\n📍 Ubicación y cómo llegar.\n📋 Horarios y políticas del hospedaje.\n🌴 Lugares turísticos y actividades en Pimentel.\n\n📖 Si deseas más información, puedes pedirme nuestra revista informativa en PDF para conocer el hospedaje y sus instalaciones.\n\n¿En qué puedo ayudarte hoy? 😊";
const clean=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const info=reply=>({reply,responseId:null,deterministic:true,mode:"consultation_information"});
export const manualConsultation=(reply=MANUAL_REPLY)=>({...info(reply),mode:"human_review_required"});
export function seasonalReference(rates=REFERENCE_RATES) {
  const date=s=>s.split("-").reverse().join("/");
  return "Tarifas publicadas en nuestra web del "+date(WEB_SEASON.start)+" al "+date(WEB_SEASON.end)+" (incluyen desayuno e IGV): "+rates.map(r=>r.name+" S/ "+WEB_SEASON.rates[r.slug]).join("; ")+". El administrador confirma la tarifa aplicable a su estadía.";
}
export function seaViewInquiry(message) {
  const t=clean(message);
  return /\b(?:vista (?:al|a el) mar|frente al mar)\b/.test(t) &&
    /\b(?:habitacion(?:es)?|cuartos?|departamentos?|precio|tarifa|costo|cuanto|consulta)\b/.test(t);
}
export function seaViewReferenceReply(message) {
  if(!seaViewInquiry(message))return null;
  const t=clean(message), r=REFERENCE_RATES.find(x=>x.slug==="familiar-2");
  if (/\b(?:piscina|desayuno|estacionamiento|mascotas?|pago|cancelar|descuento|comparar|cocina)\b/.test(t)) return null;
  return info((/\bdepartamentos?\b/.test(t)?"No tenemos una categoría publicada como departamento. ":"")+
    "La categoría Familiar 2 figura con vista al mar y acceso directo a la terraza compartida. No puedo garantizar esa vista en otras habitaciones sin confirmación de administración. "+
    (/\b(?:precio|precios|tarifa|tarifas|costo|cuanto)\b/.test(t)?seasonalReference([r])+" Fuera de esa temporada, su tarifa base referencial es S/ "+r.night+" por noche. ":"")+
    "Podemos consultar qué opción con vista al mar se ajusta mejor a su estadía; la disponibilidad y la tarifa final deben confirmarse.");
}
export function officialHotelLinks(value) {
  return String(value??"").replace(/https?:\/\/casa-huespedes-proy\.vercel\.app(?=[:/?#\s]|$)/gi,"https://www.casahuespedespimentel.com");
}
export function referenceRateReply(message) {
  const t=clean(message);
  const price=/\b(?:precios?|tarifas?|cuanto (?:cuesta|sale|vale|cobran)|costos?)\b/.test(t);
  const rooms=/\b(?:habitacion(?:es)?|cuartos?|matrimonial(?:es)?|doble(?:s)?|triple(?:s)?|familiar(?:es)?|hospedaje|alojamiento)\b/.test(t);
  if(seaViewInquiry(message)||!price||!rooms||t.length>180||/\b(?:adultos?|nin[oa]s?|hij[oa]s?|menores?|bebes?|personas?|diferencias?|comparar|servicios?|desayuno|comida|almuerzo|piscina|estacionamiento|ubicacion|direccion|pago|mascotas?|perros?|gatos?|disponib\w*|reserv\w*|descuento|rebaja|fechas?|manana|hoy|feriado|semana|noches|dias|total|vuelos?|restaurantes?|tarea|ensayo|programacion|codigo|check.in|check.out)\b/.test(t))return null;
  let selected=REFERENCE_RATES.filter(r=>{
    if(r.slug.startsWith("matrimonial"))return /\bmatrimonial(?:es)?\b/.test(t)&&(!/\b(?:estandar|ejecutiva)\b/.test(t)||t.includes(clean(r.name.split(" ").at(-1))));
    if(r.slug.startsWith("familiar"))return /\bfamiliar(?:es)?\b/.test(t)&&(!/\bfamiliar\s*[12]\b/.test(t)||t.includes(clean(r.name)));
    return new RegExp("\\b"+r.slug+"s?\\b").test(t);
  });
  if(!selected.length)selected=REFERENCE_RATES;
  return info("Tarifas base:\n"+selected.map(r=>r.name+": S/ "+r.night+" por noche ("+r.capacity+").").join("\n")+"\n\n"+REFERENCE_NOTICE+"\n\n"+seasonalReference(selected));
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
    "Eres asesor de atención al huésped. No creas, bloqueas, confirmas, modificas ni cancelas reservas; no afirmes disponibilidad ni generes enlaces de pago o registres comprobantes. Sí puedes informar tarifas y estimar el costo de la estadía con la tarifa oficial y la cantidad de noches indicada o confirmada en el contexto. Muestra tarifa por noche, cálculo y total estimado; si falta un dato indispensable, pregunta solo ese dato. Aclara que el monto es referencial, sujeto a la confirmación de tarifa y disponibilidad por administración, y que el cálculo no crea una reserva. No prometas que alguien ya atendió.",
    "Tarifas base referenciales por noche en soles y capacidades (las tarifas web de temporada se indican por separado): "+JSON.stringify(REFERENCE_RATES),
    seasonalReference(),
    "Distingue claramente tarifas base y tarifas publicadas para la temporada web; no prometas el precio de una estadía sin confirmar las fechas y el canal con administración. Utiliza exclusivamente https://www.casahuespedespimentel.com para los enlaces del hospedaje. Contesta primero la pregunta concreta. Recuerda los datos ya expresados, como viajar con pareja (dos personas); no repitas formularios ni pidas datos de reserva en consultas informativas. Si el cliente pregunta por vista al mar, responde sobre esa preferencia y no listes todas las habitaciones. Si envía datos en mensajes consecutivos, reúne lo que ya indicó y pregunta solo lo que falte para resolver su consulta; no conviertas una semana aproximada en fechas exactas de ingreso y salida.",
    "No uses importes históricos ni del motor de reservas, incluso si aparecen en el historial. Mantén ambas familiares por separado. No inventes suplementos infantiles ni descuentos; solo informa cargos que estén confirmados en las fuentes oficiales. Sí calcula el total estimado multiplicando la tarifa nocturna confirmada por las noches conocidas. Si falta la edad y es necesaria para determinar la tarifa, pregunta solo esa edad. Desde 8 años o si excede capacidad, el administrador revisa. No publiques cargos infantiles sin confirmar. "+REFERENCE_NOTICE,
    "Responde todas las preguntas informativas, sin obligar a indicar fechas para precios. Disponibilidad, confirmación o gestión de reservas, descuentos especiales, cambios, cancelaciones, comprobantes y pagos requieren revisión de administración; no digas que una solicitud se envió salvo que el flujo correspondiente lo confirme. Una pregunta por costo o un cálculo estimado sí se contesta con los datos tarifarios disponibles y no constituye una reserva. Marca handoff=true únicamente como indicador de necesidad de revisión administrativa, no como autorización para pausar la IA. Fechas de viaje, preguntas de precio, intención de hospedarse, falta de datos, servicios y demás consultas informativas no autorizan el traspaso. Responde las preguntas informativas y usa handoff=false cuando no se necesite revisión. Si se mezclan consultas y gestión, responde primero las consultas. Solo el flujo determinista de consentimiento explícito y correo enviado activa la atención humana. No solicites nombre, correo, documento, tarjetas o pago. No prometas plazos.",
    "Al comparar, explica diferencias sin elegir por el huésped. Una pregunta no es una preferencia. Si pide retomar una duda, identifica la pregunta pendiente en el historial y respóndela con los hechos disponibles. Conserva las correcciones y negaciones. Nunca repitas teléfonos de atención antiguos del historial. La única línea oficial para llamadas es +51 901 551 287.",
    "Usa los datos oficiales y herramientas de solo lectura. Los campos de capacidad y precios históricos nunca sustituyen las referencias anteriores. No expongas números físicos de habitación, información interna ni datos ajenos. No respondas temas fuera del hospedaje. Responde brevemente en el idioma del huésped. Devuelve JSON con reply y handoff.",
    "El contrato histórico siguiente aplica solo a hechos verificados sobre ubicación, servicios, políticas, estilo y seguridad que no contradigan este modo. Ignora sus reglas de reserva, cotización, pago transaccional, suplemento infantil, disponibilidad, bienvenida y consentimiento.",
    base
  ].join("\n\n");
}
