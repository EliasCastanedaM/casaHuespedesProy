// Untrusted prose cannot supply the price or the status of a stay. For
// transactional topics, publish only server-rendered facts and calculations.
const normalize = text => String(text ?? "").normalize("NFKD")
  .replace(/\p{M}|\p{Cf}/gu,"").toLowerCase().replace(/[*_~]/g,"").replace(/\s+/g," ");

function authoritativeFacts(official,lang) {
  const facts=[official.media,official.social,official.services?.answer,official.room_location,official.sea_view,official.tourism];
  if(lang==="es")facts.push(official.policy,official.payment_information,official.location);
  return [...new Set(facts.filter(x=>typeof x==="string" && x.trim()))].join("\n\n");
}

const review = {
  es:"Solo recepción puede verificar la disponibilidad y gestionar una reserva. Si deseas que te comuniquemos con recepción, escribe «hablar con un asesor». También puedo seguir ayudándote por aquí.",
  en:"Only our staff can check availability and confirm a booking. This is not a booking confirmation or a guaranteed rate.",
  pt:"Somente a administração verifica a disponibilidade e confirma reservas. Esta mensagem não confirma uma reserva nem uma tarifa final.",
  fr:"Seule la réception peut vérifier les disponibilités et confirmer une réservation. Ce message ne confirme ni réservation ni tarif définitif."
};

// The model extracts structured stay details. No free-form model output
// (including translations and links) is ever copied into a consultation.
function roomSummary(message,rooms,lang) {
  const keys=normalize(message).match(/\b(?:matrimonial|doble|triple|familiar|double|family|executive|ejecutiva)\b/g);
  const wanted=(keys||[]).map(k=>({double:"doble",family:"familiar",executive:"ejecutiva"})[k]||k);
  const people=({es:"personas",en:"guests",pt:"pessoas",fr:"personnes"})[lang]||"personas";
  return rooms.filter(r=>{
    const name=normalize(r.name);
    if(!wanted.length)return true;
    if(name.includes("familiar") && /familiar [12]\b/.test(normalize(message)))
      return normalize(message).includes(name);
    return wanted.some(k=>name.includes(k) && !(k==="matrimonial" && wanted.includes("ejecutiva")));
  }).map(r=>[r.name,r.beds,r.reference_capacity && String(r.reference_capacity).replace(/ personas$/, "")+" "+people].filter(Boolean).join(" · ")).join("\n");
}

const clarify={
  es:"¿Qué te gustaría conocer del hospedaje? Puedo ayudarte con habitaciones, fotos, servicios o un estimado para tu estadía.",
  en:"Would you like room details, photos, services or an estimate for your stay?",
  pt:"Gostaria de informações sobre quartos, fotos, serviços ou uma estimativa da estadia?",
  fr:"Souhaitez-vous des informations sur les chambres, les photos, les services ou une estimation du séjour ?"
};
export function consultationText({message,estimate,official,lang,handoff}) {
  const input=normalize(message);
  const facts=authoritativeFacts(official,lang);
  const managed=handoff || /\b(?:reserv\w*|book\w*|disponib\w*|availab\w*|cupos?|vacantes?|libres?|separar|apartar|guardar|hay espacio)\b/.test(input);
  const price=/\b(?:cuanto (?:me )?(?:saldria|sale|cuesta|seria)|precios?|tarifas?|cotiza\w*|how much|prices?|quanto custa|combien coute)\b/.test(input);
  const parts=[estimate,facts];
  if(!estimate && price && lang==="es")
    parts.push("Para calcular el alojamiento, ¿me confirmas las fechas, cuántos adultos viajan y las edades de los menores, si los hay?");
  else if(!estimate && !facts && official.rooms?.length && !managed)
    parts.push(roomSummary(message,official.rooms,lang));
  if(managed)parts.push(review[lang] || review.es);
  if(parts.some(Boolean))return parts.filter(Boolean).join("\n\n");
  if(lang==="es" && /\b(?:gracias|agradezco)\b/.test(input))return "¡Con mucho gusto! 😊";
  if(lang==="es" && /\b(?:no (?:quiero|necesito|deseo|me gustaria|me contacten)|prefiero (?:seguir|continuar) contigo)\b/.test(input))
    return "De acuerdo, sigamos por aquí. ¿En qué más puedo ayudarte?";
  if(lang==="es" && /\b(?:horarios?|a que hora|check[ -]?(?:in|out))\b/.test(input))
    return "No tengo un horario verificado para esa consulta. Si deseas que recepción lo revise, escribe «hablar con un asesor».";
  if(lang==="es" && /\b(?:asesor|recepcionista|atencion humana)\b/.test(input))
    return "Si quieres hablar con recepción, escribe «hablar con un asesor». También podemos continuar por aquí.";
  return clarify[lang] || clarify.es;
}
