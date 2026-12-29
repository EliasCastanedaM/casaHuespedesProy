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
  const clauses=String(message||"").split(/(?:[.!;,\n]+|\b(?:pero|sin embargo|en cambio|al final|ahora s[ií])\b)/i);
  const original=classifyClause(message);
  const veto=/\b(?:evit(?:a|en|ar)|impid(?:e|an)|prefiero que no|mejor no|ya no|olvidalo|dejalo|cancela (?:el contacto|la solicitud)|no lo hagas|sigo contigo|sin que me|que no me|por ahora no|no por favor|no me (?:llam|contact|pas|comuni|deriv)\w*)\b/;
  let last;
  for(const clause of clauses){
    const t=normalize(clause);
    if(!t)continue;
    const part=classifyClause(clause);
    if(veto.test(t) || (t==="no" && last?.authorized) || part.kind==="decline"){
      last={kind:"decline",authorized:false};
    }else if(part.authorized && (!last || last.kind!=="decline" ||
        /^(?:si |ahora |mejor )?(?:quiero|necesito|pasame|comunicame|prefiero hablar)\b/.test(t))){
      last=part;
    }
  }
  if(last?.kind==="decline" || (veto.test(normalize(message)) && !last))
    return {kind:"decline",authorized:false};
  if(original.kind==="information")return original;
  if(original.kind==="decline" && last?.authorized && !/^no\b/i.test(normalize(message)))
    return original;
  return last || original;
}

function classifyClause(message) {
  const input=String(message||"").replace(/(^|\s)sí(?=\s|,|$)/giu,"$1afirmativo")
    .replace(/\batenci[oó]n personalizada\b/gi,"atención personal");
  const result=classifyBase(input);
  if(result.kind!=="none" && result.kind!=="unclear")return result;
  const text=normalize(input).replace(/\b(?:administrador[ae]?|duen[ao]|encargad[ao])\b/g,"encargado");
  const connect=/\b(?:(?:(?:pueden?|podrian?) (?:ponerme|ponernos)|pong(?:an|a|as)?me|ponme) en contacto|me contacta[ns]?) con (?:el |la |un |una )?(?:recepcion|asesora?|encargado|agente|persona)\b/;
  const staffCalls=/\bque (?:alguien de |una? (?:asesora?|persona) de )?recepcion (?:me|nos) (?:escriba|llame|contacte)n?\b/;
  return connect.test(text) || staffCalls.test(text) ? {kind:"request",authorized:true} : result;
}
