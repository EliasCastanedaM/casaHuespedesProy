const clean=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

export const isRoomComparisonFollowup = message =>
  /\b(?:diferencias?|compara\w*|difference|compare)\b/.test(clean(message)) &&
  /\b(?:sus|esas|ambas|entre ellas|las dos|their|those|both)\b/.test(clean(message)) &&
  /\b(?:camas?|habitaciones?|categorias?|beds?|rooms?)\b/.test(clean(message));

export const isInlineRoomFollowup = message =>
  /^(?:me lo puedes decir|puedes decir(?:me)?lo|me lo dices|dimelo|explicamelo)(?:\s+(?:por|aqui|aca|favor|en|el|chat))*\s*$/.test(clean(message).replace(/[¿?¡!.]/g,'').trim());

export function namedRoomCategories(categories,message) {
  const text=clean(message);
  return categories.filter(c=>c.is_active!==false && (
    c.slug==='matrimonial' ? /\bmatrimonial(?: estandar)?\b/.test(text)&&!/\bmatrimonial ejecutiva\b/.test(text) :
    c.slug==='matrimonial-ejecutiva' ? /\bmatrimonial ejecutiva\b/.test(text) :
    c.slug==='familiar' ? /\bfamiliar\s*(?:1|uno)\b/.test(text) :
    c.slug==='familiar-2' ? /\bfamiliar\s*(?:2|dos)\b/.test(text) :
    c.slug==='doble' ? /\b(?:doble|double)\b/.test(text) :
    c.slug==='triple' ? /\btriple\b/.test(text) : false));
}

export function resolveRoomComparison(message,categories,history=[]) {
  if(!isRoomComparisonFollowup(message))return message;
  // The latest answer establishes the reference. Never search past a new
  // topic, a greeting or an unrelated response to recover old room names.
  const prior=[...history];
  if(prior.at(-1)?.content?.trim()===String(message).trim())prior.pop();
  const last=prior.at(-1);
  if(!['assistant','admin'].includes(last?.author||last?.role))return null;
  const mentioned=namedRoomCategories(categories,last.content);
  if(mentioned.length<2||mentioned.length>4)return null;
  return message+' — '+mentioned.map(c=>c.name).join(' y ');
}

export function followsRoomInformation(history=[]) {
  const last=history.at(-1);
  return ['assistant','admin'].includes(last?.author||last?.role) &&
    /casahuespedespimentel\.com\/habitaciones|Matrimonial|Familiar|Triple|Doble/.test(last?.content||'');
}
