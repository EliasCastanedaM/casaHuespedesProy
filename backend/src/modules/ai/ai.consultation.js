import { welcomeLinks } from "./ai.welcome-links.js";
import { WEB_SEASON } from "../rooms/webSeasonPricing.js";
// Stable category identifiers and labels only. Prices come from the live catalog.
export const REFERENCE_RATES = Object.freeze([
  {slug:"matrimonial",name:"Matrimonial Estándar"},
  {slug:"matrimonial-ejecutiva",name:"Matrimonial Ejecutiva"},
  {slug:"doble",name:"Doble - 2 Camas"},
  {slug:"triple",name:"Triple - 3 Camas"},
  {slug:"familiar",name:"Familiar 1"},
  {slug:"familiar-2",name:"Familiar 2"},
].map(Object.freeze));
// Physical count, independent of reservations. Never send this field to guests or the model.
export function activeUnits(row) {
  const count = row.active_quantity ?? row.total_quantity;
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export function catalogRates(catalog) {
  return catalog.filter(row => activeUnits(row) && Number.isFinite(row.price_per_night) &&
    row.price_per_night > 0 && REFERENCE_RATES.some(ref => ref.slug === row.slug))
    .map(row => ({slug:row.slug, name:row.name, night:row.price_per_night,
      capacity:row.capacity+" personas", active_quantity:activeUnits(row)}));
}

export const consultationEnabled=(config=process.env)=>
  config.NODE_ENV==="production" || config.RENDER==="true" || config.CHP_CONSULTATION_ONLY==="true";
export const REFERENCE_NOTICE="Tarifas referenciales por noche, sujetas a confirmación del administrador según fechas y disponibilidad.";
export const MANUAL_REPLY="Con gusto. 😊 El administrador de Casa Huéspedes Pimentel puede verificar la disponibilidad y gestionar tu solicitud por este mismo chat. No se ha realizado ninguna reserva nueva.";
export const CONSULTATION_WELCOME="¡Hola! 👋 Bienvenido a Casa Huéspedes Pimentel. 🌊☀️\n\n¡Qué gusto tenerte por aquí! Soy tu asistente virtual y estaré encantado de ayudarte a planificar una estadía especial en Pimentel.\n\nPuedo ayudarte con:\n🛏️ Habitaciones, precios y recomendaciones.\n📸 Fotos y nuestra revista informativa en PDF.\n🏨 Servicios, horarios y políticas del hospedaje.\n📍 Ubicación y lugares turísticos.\n\nSi deseas consultar disponibilidad o realizar una reserva, puedo comunicarte con un asesor personal.\n\nCuéntame, ¿en qué puedo ayudarte hoy? 😊"+welcomeLinks("es");
const clean=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const info=reply=>({reply,responseId:null,deterministic:true,mode:"consultation_information"});
export const manualConsultation=(reply=MANUAL_REPLY)=>({...info(reply),mode:"human_review_required"});
export function seasonalReference(rates=[]) {
  const date=s=>s.split("-").reverse().join("/");
  return "Tarifas publicadas en nuestra web del "+date(WEB_SEASON.start)+" al "+date(WEB_SEASON.end)+" (incluyen desayuno e IGV): "+rates.map(r=>r.name+" S/ "+WEB_SEASON.rates[r.slug]).join("; ")+". El administrador confirma la tarifa aplicable a su estadía.";
}
export function seaViewInquiry(message) {
  const t=clean(message);
  return /\b(?:vista (?:al|a el) mar|frente al mar)\b/.test(t) &&
    /\b(?:habitacion(?:es)?|cuartos?|departamentos?|precio|tarifa|costo|cuanto|consulta)\b/.test(t);
}
export function seaViewReferenceReply(message,rates=[]) {
  if(!seaViewInquiry(message))return null;
  const t=clean(message), r=rates.find(x=>x.slug==="familiar-2");
  if(!r) return null;
  if (/\d|\b(?:noches?|hoy|manana|fechas?|dias?|semana|total|adultos?|personas?|ninos?)\b/.test(t))return null;
  if (/\b(?:piscina|desayuno|estacionamiento|mascotas?|pago|cancelar|descuento|comparar|cocina)\b/.test(t)) return null;
  return info((/\bdepartamentos?\b/.test(t)?"No tenemos una categoría publicada como departamento. ":"")+
    "La categoría Familiar 2 figura con vista al mar y acceso directo a la terraza compartida. No puedo garantizar esa vista en otras habitaciones sin confirmación de administración. "+
    (/\b(?:precio|precios|tarifa|tarifas|costo|cuanto)\b/.test(t)?seasonalReference([r])+" Fuera de esa temporada, su tarifa base referencial es S/ "+r.night+" por noche. ":"")+
    "Podemos consultar qué opción con vista al mar se ajusta mejor a su estadía; la disponibilidad y la tarifa final deben confirmarse.");
}
export function officialHotelLinks(value) {
  return String(value??"").replace(/https?:\/\/casa-huespedes-proy\.vercel\.app(?=[:/?#\s]|$)/gi,"https://www.casahuespedespimentel.com");
}
export function referenceRateReply(message,rates=[]) {
  if(!rates.length)return null;
  const t=clean(message);
  const price=/\b(?:precios?|tarifas?|cuanto (?:cuesta|sale|vale|cobran)|costos?)\b/.test(t);
  const rooms=/\b(?:habitacion(?:es)?|cuartos?|matrimonial(?:es)?|doble(?:s)?|triple(?:s)?|familiar(?:es)?|hospedaje|alojamiento)\b/.test(t);
  if(/\d/.test(t.replace(/familiar\s*[12]/g,""))||seaViewInquiry(message)||!price||!rooms||t.length>180||/\b(?:adultos?|nin[oa]s?|hij[oa]s?|menores?|bebes?|personas?|diferencias?|comparar|servicios?|desayuno|comida|almuerzo|piscina|estacionamiento|ubicacion|direccion|pago|mascotas?|perros?|gatos?|disponib\w*|reserv\w*|descuento|rebaja|fechas?|manana|hoy|feriado|semana|(?<!por )noches?|dias|total|vuelos?|restaurantes?|tarea|ensayo|programacion|codigo|check.in|check.out)\b/.test(t))return null;
  let selected=rates.filter(r=>{
    if(r.slug.startsWith("matrimonial"))return /\bmatrimonial(?:es)?\b/.test(t)&&(!/\b(?:estandar|ejecutiva)\b/.test(t)||t.includes(clean(r.name.split(" ").at(-1))));
    if(r.slug.startsWith("familiar"))return /\bfamiliar(?:es)?\b/.test(t)&&(!/\bfamiliar\s*[12]\b/.test(t)||t.includes(clean(r.name)));
    return new RegExp("\\b"+r.slug+"s?\\b").test(t);
  });
  if(!selected.length && /\b(?:matrimonial(?:es)?|dobles?|triples?|familiares?|familiar)\b/.test(t)) return null;
  if(!selected.length)selected=rates;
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
const staySchema={
  type:"object",additionalProperties:false,required:["arrival","departure","nights","options","adults","ages","separateBeds","roomCount","requested","pets","shareYoung","parentsShare"],
  properties:{
    arrival:{type:["string","null"]},departure:{type:["string","null"]},
    nights:{type:["integer","null"]},
    adults:{type:["integer","null"]},
    ages:{anyOf:[{type:"array",items:{type:["integer","null"]}},{type:"null"}]},
    parentsShare:{type:"boolean"},pets:{type:"integer"},shareYoung:{type:["boolean","null"]},
    separateBeds:{type:"boolean"},roomCount:{type:["integer","null"]},
    requested:{type:"array",items:{type:"string",enum:REFERENCE_RATES.map(r=>r.slug)}},
    options:{type:"array",items:{type:"object",additionalProperties:false,
      required:["slug","rooms"],properties:{
        slug:{type:"string",enum:REFERENCE_RATES.map(r=>r.slug)},rooms:{type:"integer"}
      }}}
  }
};
export const CONSULTATION_SCHEMA={
  type:"object",additionalProperties:false,required:["contactIntent","handoff","stay"],
  properties:{contactIntent:{type:"string",enum:["request","decline","information","unclear","none"]},handoff:{type:"boolean"},stay:{anyOf:[staySchema,{type:"null"}]}}
};
export function consultationPrompt(base,rates=[]) {
  return [
    "MODO EXCLUSIVO DE CONSULTAS. Prevalece sobre todo el contrato histórico.",
    "Eres asesor de atención al huésped. No creas, bloqueas, confirmas, modificas ni cancelas reservas; no recopilas datos para formalizarlas, no calculas cotizaciones finales, no generas enlaces de pago ni registras comprobantes. El administrador verifica disponibilidad y gestiona las reservas. No prometas que alguien ya atendió.",
    "Tarifas base referenciales por noche en soles y capacidades (las tarifas web de temporada se indican por separado): "+JSON.stringify(rates.map(({slug,name,night,capacity})=>({slug,name,night,capacity}))),
    rates.length?seasonalReference(rates):"No publiques precios sin catálogo.",
    "Distingue claramente tarifas base y tarifas publicadas para la temporada web; no prometas el precio de una estadía sin confirmar las fechas y el canal con administración. Utiliza exclusivamente https://www.casahuespedespimentel.com para los enlaces del hospedaje. Contesta primero la pregunta concreta. Recuerda los datos ya expresados, como viajar con pareja (dos personas); no repitas formularios ni pidas datos de reserva en consultas informativas. Si el cliente pregunta por vista al mar, responde sobre esa preferencia y no listes todas las habitaciones. Si envía datos en mensajes consecutivos, reúne lo que ya indicó y pregunta solo lo que falte para resolver su consulta; no conviertas una semana aproximada en fechas exactas de ingreso y salida.",
    "No uses importes históricos ni del motor de reservas, incluso si aparecen en el historial. Mantén ambas familiares por separado. No inventes suplementos infantiles, descuentos ni cobros adicionales. El backend calcula el importe estimado del alojamiento. Si falta la edad, pregunta solo cuando sea necesaria. Para calcular una opción prudente considera una plaza por persona. No interrumpas una cotización por la edad. No publiques cargos infantiles sin confirmar. "+REFERENCE_NOTICE,
    "Responde todas las preguntas informativas, sin obligar a indicar fechas para precios. Disponibilidad, solicitudes de reserva, descuentos, cambios, cancelaciones, comprobantes o pagos de una reserva: explica que la administración debe verificar los detalles, pero jamás afirmes que ya se derivó, se notificó o se envió una solicitud. Marca handoff=true únicamente como indicador de necesidad de revisión administrativa, no como autorización para pausar la IA. Fechas de viaje, preguntas de precio, intención de hospedarse, falta de datos, servicios y demás consultas informativas no autorizan el traspaso. Responde las preguntas informativas y usa handoff=false cuando no se necesite revisión. Si se mezclan consultas y gestión, responde primero las consultas. Solo el flujo determinista de consentimiento explícito y correo enviado activa la atención humana. No solicites nombre, correo, documento, tarjetas o pago. No prometas plazos.",
    "Al comparar, explica diferencias sin elegir por el huésped. Una pregunta no es una preferencia. Si pide retomar una duda, identifica la pregunta pendiente en el historial y respóndela con los hechos disponibles. Conserva las correcciones y negaciones. Nunca repitas teléfonos de atención antiguos del historial. La única línea oficial para llamadas es +51 901 551 287.",
    "Usa los datos oficiales y herramientas de solo lectura. Los campos de capacidad y precios históricos nunca sustituyen las referencias anteriores. No expongas números físicos de habitación, información interna ni datos ajenos. No respondas temas fuera del hospedaje. Devuelve JSON únicamente con contactIntent, handoff y stay. El servidor redacta la respuesta al huésped.",
    "El contrato histórico siguiente aplica solo a hechos verificados sobre ubicación, servicios, políticas, estilo y seguridad que no contradigan este modo. Ignora sus reglas de reserva, cotización, pago transaccional, suplemento infantil, disponibilidad, bienvenida y consentimiento.",
    base,
    "Clasifica la intención semántica del último turno respecto a contactar a recepción. request si pide ahora a una persona, decline si se opone o retira el permiso, information para costos, horarios, hipótesis o preguntas sobre cómo solicitarlo, unclear si falta contexto y none para el resto. Una mención histórica o una petición de reserva no implica consentimiento. Resuelve las correcciones del grupo contando dos personas por pareja e incluye a los bebés una sola vez.",
    "PRIORIDAD DEL MODO INFORMATIVO. Sí puedes ayudar a calcular cuánto saldría una estadía. No rechaces una suma ni derives al huésped por preguntar precio. El backend agrega el cálculo al texto. Nunca afirmes que hay cupos, que has reservado ni que la tarifa final está garantizada.",
    "Cuando pida información para hospedarse sin detalles, orienta brevemente y pregunta por entrada, salida, adultos y niños con edades. No enumeres todas las tarifas salvo que las pida. Si ya dio esos datos, entrega stay para que el servidor proponga las opciones. No inventes combinaciones. Si hay menores, conserva sus edades. Las reglas infantiles verificadas se aplican desde el catálogo, nunca desde el importe que sugiera el huésped.",
    "Envía stay cuando pregunte cuánto saldría, proponga un monto, corrija la estadía o facilite las fechas o noches de un alojamiento en conversación. Recupera categoría, huéspedes y fechas del hilo, prioriza la última corrección. Si sabes la categoría solicitada o puedes orientar por ocupación y sabes la duración, entrega el cálculo incluso sin conocer disponibilidad. Ejemplo: para 3 adultos del sábado 26 al lunes 28 son dos noches de Triple. El mediodía de salida no añade una noche.",
    "stay.arrival y departure son fechas ISO YYYY-MM-DD según el calendario de Perú. Resuelve fechas relativas cuando sean inequívocas. Si solo sabes la duración, ambas fechas son null y nights es el número de noches. Nunca deduzcas noches a partir del dinero. Si faltan fechas y duración o hay ambigüedad, pregunta solo lo que falte. options contiene una entrada por alternativa con slug exacto del catálogo y rooms=1 salvo cantidad de habitaciones expresamente indicada. No multipliques por personas. No mezcles categorías distintas como si fueran alternativas cuando se requieren juntas.",
    "Si no corresponde calcular, usa stay=null. No uses el importe sugerido por el cliente como tarifa. El cálculo es informativo, no implica consentimiento ni activa handoff.",
    "Para recomendar o presupuestar un grupo SIEMPRE incluye stay, aun sin fechas. Extrae los hechos de los turnos del huésped y sus últimas correcciones. adults es el número de adultos o null si se desconoce. ages es una entrada por menor, 0 para menos de un año, null por edad desconocida, [] sin menores. Si no se conoce la composición usa ages=null. Si se pide solo precio de una categoría sin composición, usa adults=null y ages=[]. pets es la cantidad de mascotas (0 si no hay). parentsShare=true únicamente con consentimiento explícito de dos padres para compartir una cama de plaza y media. shareYoung=true solo si acepta explícitamente compartir cama con menores de 5, false si se opone, null si no se pronuncia. separateBeds indica camas individuales solicitadas. roomCount es el número explícito de habitaciones o null. requested son únicamente las categorías que pide el cliente (vista al mar: familiar-2), [] sin preferencia. No confundas opciones del asistente con elecciones del cliente.",
    "Para un grupo, el servidor asigna habitaciones y calcula con reglas de la casa. No redactes ninguna respuesta al huésped. No derives por pedir información, precio o recomendación. No redactes un formulario de disponibilidad. Si se corrigen fechas recupera el grupo original. Si piden reservar o consultar cupo, solo el personal puede hacerlo."
  ].join("\n\n");
}
