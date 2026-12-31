import {contactIntent as classifyBase} from "./ai.human-assistance.js";

function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();
}

// A mention of a person is not an instruction. Keep the kind of speech act
// separate from authorization, including when the last turn was a menu.
// Resolve a reversal within this turn before interpreting the menu or
// allowing a side effect. Never infer consent from earlier guest messages.
export function contactIntent(message) {
  const normalized=normalize(message);
  // Quoted examples are not requests, even if the reviewer misreads the quote.
  if (/\bsi (?:escribo|digo|pongo|envio|te digo|te escribo)\b/.test(normalized) &&
      /\b(?:asesora?|recepcion|persona|humano|contacto)\b/.test(normalized))
    return {kind:"information",authorized:false};
  const clauses=String(message||"").split(/(?:[.!;,\n]+|\b(?:pero|sin embargo|en cambio|al final|ahora s[ií])\b)/i);
  const original=classifyClause(message);
  if (contactPaused(message) && original.authorized) return {kind:"unclear",authorized:false};
  const veto=/\b(?:evit(?:a|en|ar)|impid(?:e|an)|prefiero que no|mejor no|ya no|olvidalo|dejalo|cancela (?:el contacto|la solicitud)|no lo hagas|sigo contigo|sin que me|que no me|por ahora no|no por favor|no me (?:llam|contact|pas|comuni|deriv)\w*)\b/;
  let last;
  for(const clause of clauses){
    const t=normalize(clause);
    if(!t)continue;
    if (/^(?:opcion|option|opcao) 1(?: por favor)?$/.test(t))return {kind:"decline",authorized:false};
    // Rejecting the bot alone neither grants nor revokes permission for staff.
    if (/^(?:ya )?no (?:quiero|deseo|necesito) (?:el |la |un |una )?(?:bot|ia|asistente virtual)$/.test(t))continue;
    const part=classifyClause(clause);
    if(withdrawal.some(pattern=>pattern.test(t)) || veto.test(t) || (t==="no" && last?.authorized) || part.kind==="decline"){
      last={kind:"decline",authorized:false};
    }else if(part.authorized && (!last || last.kind!=="decline" ||
        /^(?:si |ahora |mejor )?(?:quiero|necesito|pasame|comunicame|prefiero hablar)\b/.test(t))){
      last=part;
    }
  }
  if(last?.kind==="decline" || (veto.test(normalized) && !last))
    return {kind:"decline",authorized:false};
  if(original.kind==="information")return original;
  if(original.kind==="decline" && last?.authorized && !/^no\b/i.test(normalize(message)))
    return original;
  return last || original;
}

// Shared by the initial decision and the last check before queuing a notice.
const withdrawal=[
  /\b(?:me arrepenti|ya consegui ayuda|ya quedo resuelto|olvida lo anterior|al final no|dejemoslo ahi|no le digas nada|no hace falta avisar)\b/,
  /\b(?:anul|cancel|revoc|retir|suspend)(?:a|ar|en|o|amos) (?:por favor )?(?:(?:mi|la|el|este|esa|ese|su) )?(?:solicitud|aviso|contacto|autorizacion|consentimiento|peticion|pedido|derivacion|correo)\b/,
  /\bno (?:le |les |me |nos )?(?:avis|notifiqu|envi|mand|inform|escrib)(?:e|es|en|ar)\b/,
  /\bya (?:(?:lo |se )?(?:resolvi|resolvimos|resolvio|solucione|soluciono)|(?:hable|hablamos) con (?:la )?recepcion)\b/,
  /\bno (?:hace falta|es necesario)(?=$| gracias| que (?:me|nos|llamen|avisen|contacten)| el (?:aviso|contacto))/,
  /\bya (?:me|nos) atendieron\b/,
  /\bcancel(?:a|en|ar) (?:el aviso|mi solicitud|la derivacion|la peticion)\b/,
  /\bdej(?:a|en) sin efecto (?:mi|la) solicitud\b/,
  /\bno (?:me |nos )?(?:envien|envies|manden|mandes) (?:nada|el aviso)\b/,
  /^(?:mejor |por favor )?(?:prefiero |quiero )?(?:seguir|continuar|sigo) con (?:el |la )?(?:bot|ia|asistente virtual)\b/
];

function classifyClause(message) {
  const input=String(message||"").replace(/(^|\s)sí(?=\s|,|$)/giu,"$1afirmativo")
    .replace(/\batenci[oó]n personalizada\b/gi,"atención personal");
  const result=classifyBase(input);
  if(result.kind!=="none" && result.kind!=="unclear")return result;
  const text=normalize(input).replace(/\b(?:administrador[ae]?|duen[ao]|encargad[ao])\b/g,"encargado");
  const attended=/^(?:por favor )?(?:me gustaria|quiero|necesito|quisiera|deseo) que (?:me|nos) (?:atienda|atendiera|atendiese)n? (?:una? |la |el )?(?:persona|asesora?|recepcion|agente|encargado)\b/;
  const directConnect=/^(?:por favor )?me (?:(?:puede[ns]?|podria[ns]?) poner|pone[ns]?) en contacto con (?:el |la |una? )?(?:recepcion|asesora?|encargado|agente|persona)\b/;
  const personalCallback=/^(?:por favor )?(?:quiero|quisiera|deseo|necesito|me gustaria) que (?:una? |el |la )?(?:asesora?|encargado|agente) (?:me|nos) (?:escriba|llame|contacte)\b/;
  const connect=/\b(?:(?:(?:pueden?|podrian?) (?:ponerme|ponernos)|pong(?:an|a|as)?me|ponme) en contacto|me contacta[ns]?) con (?:el |la |un |una )?(?:recepcion|asesora?|encargado|agente|persona)\b/;
  const staffCalls=/\bque (?:alguien de |una? (?:asesora?|persona) de )?recepcion (?:me|nos) (?:escriba|llame|contacte)n?\b/;
  return attended.test(text) || directConnect.test(text) || personalCallback.test(text) || connect.test(text) || staffCalls.test(text) ? {kind:"request",authorized:true} : result;
}

export function contactPaused(content) {
  const t=normalize(content);
  return /(?:^| )(?:espera(?: un (?:poquito|momento))?|un momento|no se|no estoy segur[oa]|tal vez|quizas|mejor despues|todavia no|voy a pensarlo|lo voy a pensar|dejame pensarlo|lo pensare|tengo una duda antes)(?: por favor)?$/.test(t);
}

// A detail can maintain an active request, never initiate one on its own.
export function preservesContact(content, initial="") {
  if (typeof content!=="string" || content.length>120 || /[?¿]/.test(content)) return false;
  const t=normalize(content).replace(/ (?:por favor|gracias)$/,"");
  if (!t || contactPaused(content) || contactIntent(content).kind==="decline") return false;
  if (/^(?:me llamo|mi nombre es|soy) /.test(t)) {
    // Do not consume a second clause as part of a name.
    const name=content.trim().replace(/[, ]+gracias[.! ]*$/i,"").replace(/[.!]+$/,"");
    return /^(?:me llamo|mi nombre es|soy) \p{L}+(?: \p{L}+){0,3}$/iu.test(name) &&
      !/\b(?:no|sin|pero|espera|alto|basta|olvida|cancel\w*|anul\w*|desist\w*|retiro|mejor|ya|dejalo|pare|deten\w*|nada)\b/.test(t);
  }
  if (normalize(content)==="si por favor" || /^(?:muchas gracias|gracias|ok|perfecto|de acuerdo|por favor que me (?:llamen|escriban|contacten))$/.test(t)) return true;
  if (/^(?:mi (?:numero|telefono|celular) es )?\+?[\d -]{7,22}$/.test(t)) return true;
  if (/^(?:por (?:whatsapp|este medio|este chat|telefono|mensaje)|(?:despues de|a partir de|a) las? (?:[01]?\d|2[0-3])(?: [0-5]\d)?(?: am| pm| de la tarde| de la manana)?)$/.test(t)) return true;
  if (/^(?:(?:es )?para|llegamos|llegaremos) (?:hoy|manana|pasado manana|(?:el )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2} de [a-z]+))$/.test(t)) return true;
  if (/^(?:los |las )?(?:nin[oa]s|menores|hij[oa]s) tienen \d{1,2}(?: y \d{1,2})* anos$/.test(t)) return true;
  // A new quantity cannot silently replace an existing one. Let the newer
  // message handle revisions to a dimension already present.
  const prior=normalize(initial);
  if (!prior) return false;
  if (/^(?:son |por )?\d{1,2} noches?$/.test(t) || /^del \d{1,2} al \d{1,2} de [a-z]+(?: de \d{4})?$/.test(t))
    return !/\b(?:noches?|semana|del? \d|al \d)\b/.test(prior);
  return /^(?:somos|seremos|(?:es )?para) (?:\d{1,2}|un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez) (?:personas?|adult[oa]s?|huespedes?)$/.test(t) &&
    !/\b(?:personas?|adult[oa]s?|huespedes?|somos|seremos|parejas?|familias?|reservar para \d)\b/.test(prior);
}
