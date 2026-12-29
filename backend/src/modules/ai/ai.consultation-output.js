// Untrusted prose cannot supply the price or the status of a stay. For
// transactional topics, publish only server-rendered facts and calculations.
const normalize = text => String(text ?? "").normalize("NFKD")
  .replace(/\p{M}|\p{Cf}/gu,"").toLowerCase().replace(/[*_~]/g,"").replace(/\s+/g," ");

const statusClaims = [
  /\b(?:reserv\w*|book(?:ed|ing|ings)?|confirm\w*|disponib\w*|disponiv\w*|availability|available|unavailable|cupos?|vacantes?|vacanc\w*)\b/,
  /\b(?:garanti\w*|guarante\w*|asegurad[oa]s?|asegure|apartamos|aparte|separe|separamos|bloquee|bloqueamos|quedo registrada|a tu nombre)\b/,
  /\b(?:apartad[oa]s?|bloquead[oa]s?|agotad[oa]s?|sold out|sin lugar|quedan? habitaciones|(?:tenemos|hay) (?:una? |\d+ )?habitacion(?:es)?)\b/,
  /\b(?:habitacion|cuarto|alojamiento|estadia)\b.{0,30}\b(?:list[oa]|separad[oa]|registrad[oa]|libre)\b/,
  /\bya (?:(?:te|le|les|lo|se) )?(?:notifique|notifico|avise|derive|envie|registre|separo|separe|comunique|asigne)\b/
];
const mentionsCommitment = text => statusClaims.some(pattern=>pattern.test(text));

function mentionsPrice(text) {
  return /\p{Sc}|\bs\s*\/\.?\s*\d|\d\s*sol\b/u.test(text) ||
    /\b(?:pen|usd|eur|soles|dolares|euros|tarifa\w*|precios?|importe|subtotal|total a pagar|per night|por noche|par nuit|por noite)\b/.test(text) ||
    /\b(?:cuesta\w*|sale|seria\w*|total|costs?|rates?|price|valor|monto|pagar|abonar)\D{0,16}\d/.test(text);
}

function authoritativeFacts(official,lang) {
  const facts=[official.services?.answer,official.room_location,official.sea_view,official.tourism];
  if(lang==="es")facts.push(official.policy,official.payment_information,official.location);
  return [...new Set(facts.filter(x=>typeof x==="string" && x.trim()))].join("\n\n");
}

const review = {
  es:"Solo administración puede verificar la disponibilidad y confirmar una reserva. Este mensaje no confirma una reserva ni una tarifa final.",
  en:"Only our staff can check availability and confirm a booking. This is not a booking confirmation or a guaranteed rate.",
  pt:"Somente a administração verifica a disponibilidade e confirma reservas. Esta mensagem não confirma uma reserva nem uma tarifa final.",
  fr:"Seule la réception peut vérifier les disponibilités et confirmer une réservation. Ce message ne confirme ni réservation ni tarif définitif."
};

export function consultationText({message,prose,estimate,official,lang,handoff}) {
  const text=normalize(prose);
  const managed=handoff || mentionsCommitment(text) || mentionsCommitment(normalize(message));
  const priceRequest=/\b(?:cuanto (?:me )?(?:saldria|sale|cuesta|seria)|precios?|tarifas?|cotiza\w*|how much|prices?|quanto custa|combien coute)\b/.test(normalize(message));
  if (!estimate && !managed && !mentionsPrice(text) && !priceRequest) return prose;
  const facts=authoritativeFacts(official,lang);
  if (estimate) return [estimate,facts].filter(Boolean).join("\n\n");
  if (priceRequest && !managed && !facts && lang==="es")
    return "Para calcular el alojamiento, ¿me confirmas las fechas, cuántos adultos viajan y las edades de los menores, si los hay?";
  if (managed || !facts) return [facts,review[lang] || review.es].filter(Boolean).join("\n\n");
  return facts;
}
