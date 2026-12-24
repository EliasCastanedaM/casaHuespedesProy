import { REFERENCE_RATES, consultationEnabled } from "../ai/ai.consultation.js";
export const INVITE="¿Desea que enviemos su solicitud de hospedaje a nuestra administración para verificar la disponibilidad y coordinar su reserva?\n\nSi está de acuerdo, responda «Sí, quiero». 😊";
export const INVITE_OPTIONS=INVITE;
export const enabled=(config=process.env)=>consultationEnabled(config)&&config.CHP_AVAILABILITY_INTEREST==="true";
const clean=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const text=v=>String(v??"").trim().slice(0,350);
const normalize=v=>clean(v).replace(/^[¿¡\s]+|[?!.,\s]+$/g,"");
export const consent=v=>/^(?:si[, ]+quiero(?: consultar (?:la )?disponibilidad)?|yes[, ]+i (?:do|want to check availability))$/.test(normalize(v));
export const decline=v=>/^(?:no(?:[, ]+gracias)?|no quiero|solo estoy consultando|solo consultaba|no por ahora)$/.test(normalize(v));
const rawDirectInterest=v=>/^(?:hola[, ]+)?(?:quiero|quisiera|deseo|necesito|me gustaria|puedo|podemos)\s+(?:reservar|hacer una reserva|hospedarme|hospedarnos|alojarme|alojarnos|separar|bloquear|consultar (?:la )?disponibilidad|saber si (?:hay|tienen))\b/.test(normalize(v)) || /^(?:hay|tienen|tendran)\s+(?:alguna\s+|una\s+|la\s+)?(?:habitacion(?:es)?|cuartos?|doble|triple|matrimonial|familiar|disponibilidad)\b.*\b(?:disponib\w*|hoy|manana|fecha|para|noche)/.test(normalize(v)) || /^(?:hay|tienen|quisiera saber la)\s+disponibilidad\b/.test(normalize(v));
export const directInterest=v=>!/\b(?:restaurantes?|mesas?|vuelos?|pasajes?|taxis?|citas?|entradas?|tareas?|programacion)\b/.test(clean(v)) && (rawDirectInterest(v)||/^(?:tienen|hay|quisiera saber si tienen)\s+(?:disponibles?\s+)?(?:alguna\s+|una\s+|la\s+)?(?:habitacion(?:es)?|cuartos?|doble|triple|matrimonial|familiar)\b.*\b(?:disponib\w*|hoy|manana|fecha|para|noche)/.test(normalize(v))||/^(?:i (?:want|would like|need) to (?:book|reserve|check availability)|is (?:a |the )?room available|do you have (?:a |any )?rooms? available)\b/.test(normalize(v)));
export function hasOffer(v){return String(v??"").includes(INVITE)||String(v??"").includes(INVITE_OPTIONS);}
export function roomMatches(v){
 const t=clean(v);
 const found=REFERENCE_RATES.filter(r=>clean(r.name).split(" - ")[0] && t.includes(clean(r.name).split(" - ")[0]));
 if(found.length)return found;
 if(/\bmatrimonial(?:es)?\b/.test(t))return REFERENCE_RATES.slice(0,2);
 if(/\bfamiliar(?:es)?\b/.test(t))return REFERENCE_RATES.slice(4);
 return [];
}
export function offerForAnswer(message,reply){
 if(hasOffer(reply)||!reply)return reply;
 const t=clean(message), a=clean(reply);
 if(!/\b(?:precios?|tarifas?|cuanto cuesta|cuanto sale|cuanto me costaria|cuanto costaria|recomiend\w*|habitacion(?:es)?|matrimonial\w*|doble|triple|familiar|room|rooms)\b/.test(t))return reply;
 if(!roomMatches(reply).length||!/\bs\/\s*\d+|\b(?:capacidad|adultos|personas|camas)\b/.test(a))return reply;
 if(/\b(?:no quiero reservar|sin reservar|solo consultaba|no por ahora)\b/.test(t))return reply;
 return reply+"\n\n"+(roomMatches(reply).length===1?INVITE:INVITE_OPTIONS);
}
export function invitation(message){
 const rooms=roomMatches(message);
 const details=rooms.length===1?rooms[0].name+": S/ "+rooms[0].night+" por noche, tarifa referencial ("+rooms[0].capacity+").\n\n":"";
 return details+(rooms.length===1?INVITE:INVITE_OPTIONS);
}
// Store literal guest phrases, not inferred calendar dates or unsupported ages.
// Latest explicit evidence wins; unknown fields remain pending for staff.
export function extractFacts(messages){
 let facts={};
 for(const raw of messages){
  const t=text(raw), n=clean(t);
  if(!t||consent(t)||decline(t))continue;
  const room=roomMatches(t);
  if(/\b(?:sin preferencia|cualquier habitacion|cualquiera|aun no he elegido|aun no decido)\b/.test(n)){facts.room_name="Sin preferencia (por definir)";facts.reference_rate=null;}
  else if(room.length===1){facts.room_name=room[0].name;facts.reference_rate=room[0].night;}
  else if(room.length>1){delete facts.room_name;delete facts.reference_rate;}
  const date=t.match(/\b(?:del?\s+)?\d{1,2}\s*(?:al|hasta|a|[-–])\s*\d{1,2}(?:\s+de\s+[\p{L}]+)?(?:\s+de\s+\d{4})?\b/iu)
   ||t.match(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\s*(?:al|hasta|a|y|[-–])\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/iu)
   ||t.match(/\b(?:hoy|mañana|pasado mañana|este fin de semana|el próximo fin de semana|today|tomorrow)\b(?:[^.!?]{0,45}\b(?:noches?|nights?))?/iu)
   ||t.match(/\b(?:ingreso|entrada|llegada|check.in|salida|check.out)\b[^.!?]{0,110}/iu);
  if(date)facts.dates_text=text(date[0]);
  else if(/\b(?:la proxima semana|la siguiente semana|la semana que viene)\b/.test(n)&&!facts.dates_text)facts.dates_text=t;
  const counts=[...t.matchAll(/\b(?:\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nine|two|three|four)\s+(?:adultos?|personas?|niños?|niñas?|huespedes?|huéspedes?|menores?|hijos?|adults?|children|kids?|guests?)\b/giu)].map(m=>m[0]);
  const ages=[...t.matchAll(/\b(?:de\s+)?\d{1,2}(?:\s*(?:,|y|e)\s*\d{1,2})*\s*años\b/giu)].map(m=>m[0]);
  if(counts.length)facts.guests_text=text([...counts,...ages].join("; "));
  else if(/\b(?:mi pareja y yo|somos una pareja|yo y mi pareja|(?:ire|voy|viajo|viajare|estare|voy a ir) con mi pareja|con mi pareja)\b/.test(n)&&!/\b(?:hijos?|hijas?|ninos?|ninas?|bebes?|menores?|amigos?|familia|padres?|hermanos?)\b/.test(n))facts.guests_text="Una pareja (2 personas)";
  const preferences=[...t.matchAll(/\b(?:vista al mar|terraza|(?:primer|segundo|tercer|cuarto|quinto|\d{1,2})\s+piso|ventana|(?:sin\s+)?mascotas?|(?:sin\s+)?perros?|(?:sin\s+)?gatos?|camas separadas|sea view|pets?)\b/giu)].map(m=>m[0]);
  if(preferences.length)facts.preferences_text=text(preferences.join("; "));
 }
 return facts;
}
export const missing=facts=>[!facts.room_name&&"qué habitación prefiere",(!facts.dates_text||/\b(?:proxima semana|siguiente semana|semana que viene)\b/.test(clean(facts.dates_text)))&&"sus fechas de ingreso y salida",!facts.guests_text&&"cuántos adultos y niños viajarán (con sus edades)"].filter(Boolean);
export const ASK_PREFIX="¡Perfecto! 😊 Para que el administrador revise tu solicitud, indícame ";
export const REGISTERED="¡Gracias! 😊 Su solicitud quedó registrada para enviarla a nuestra administración. El equipo verificará la disponibilidad y coordinará los detalles por este chat. Esto no confirma una reserva.";
export const result=reply=>({reply,mode:"consultation_information",responseId:null,deterministic:true});

// Only unambiguous standalone facts can be grouped with the next fact.
// Never group an inquiry, consent, PDF request or management action.
export function isStayFactFragment(value) {
 const t=normalize(value);
 return /^(?:(?:y\s+)?(?:ire|voy|viajo|viajare|estare|voy a ir) con mi pareja|(?:y\s+)?(?:somos|seremos) (?:dos|2) (?:adultos|personas)|(?:y\s+)?(?:es|sera|seria|viajamos|iremos) (?:la proxima semana|la siguiente semana|la semana que viene)|(?:y\s+)?(?:la proxima semana|la siguiente semana|la semana que viene))$/.test(t);
}
