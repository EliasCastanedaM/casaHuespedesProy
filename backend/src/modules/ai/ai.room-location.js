import { mentionedFloors, roomFeatures, roomPreferenceLabel } from '../rooms/roomPreferences.js';

const clean = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Information only. An affirmative floor preference belongs to the booking
// flow, which checks the actual physical units available on the requested dates.
export function isRoomLocationInquiry(message) {
  const text = clean(message);
  if (/\b(?:quiero|quisiera|prefiero|necesito|busco|reservar|reserva|i want|i need|would like|book)\b/.test(text)) return false;
  if (/\b(?:disponibilidad|disponible|available|adultos?|personas?|guests?)\b|\d{1,2}\/\d{1,2}|\d{4}-\d{2}-\d{2}/.test(text)) return false;
  return /\b(?:piso|pisos|floor|floors)\b/.test(text) && /\b(?:habitacion\w*|familiar\w*|matrimonial\w*|doble|triple|rooms?|hay|tienen|cuales|cual|que)\b/.test(text) ||
    /\b(?:donde (?:esta|estan|queda|quedan)|ubicacion|ubicada\w*)\b/.test(text) && /\b(?:familiar\w*|matrimonial\w*|doble|triple)\b/.test(text) ||
    /\b(?:terraza|terrace|areas comunes)\b/.test(text) && /\b(?:familiar|privad\w*|exclusiv\w*|compartid\w*|comun\w*|shared|private)\b/.test(text);
}

export function formatRoomLocationReply(categories, inventory, message, language = 'es') {
  const text = clean(message), en = language === 'en';
  let common = en
    ? 'The terrace is shared with the other guests. Direct access from a room does not make it private.'
    : 'La terraza es compartida con los demás huéspedes. El acceso directo desde una habitación no la convierte en privada.';
  const terms = ({
    es:{unknown:'piso por confirmar',room:'habitación',rooms:'habitaciones',terrace:'acceso directo a la terraza compartida',sea:'vista al mar',interior:'vista interior',missing:'No puedo confirmar una habitación en ese piso con el inventario registrado.',availability:'La disponibilidad para tus fechas debe verificarse.',areas:' La cocina y el salón también son compartidos.'},
    en:{unknown:'floor not confirmed',room:'room',rooms:'rooms',terrace:'direct access to the shared terrace',sea:'sea view',interior:'interior view',missing:'I cannot confirm a room on that floor from the recorded inventory.',availability:'Availability for your dates must still be checked.',areas:' The kitchen and lounge are also shared.'},
    pt:{unknown:'andar a confirmar',room:'quarto',rooms:'quartos',terrace:'acesso direto ao terraço compartilhado',sea:'vista para o mar',interior:'vista interna',missing:'Não posso confirmar um quarto nesse andar com o inventário registrado.',availability:'A disponibilidade para suas datas precisa ser verificada.',areas:' A cozinha e a sala também são compartilhadas.'},
    fr:{unknown:'étage à confirmer',room:'chambre',rooms:'chambres',terrace:'accès direct à la terrasse commune',sea:'vue sur la mer',interior:'vue intérieure',missing:"Je ne peux confirmer une chambre à cet étage avec l'inventaire enregistré.",availability:'La disponibilité pour vos dates reste à vérifier.',areas:' La cuisine et le salon sont également partagés.'},
  })[language] || null;
  if (!terms) return formatRoomLocationReply(categories,inventory,message,'es');
  if (language==='pt') common='O terraço é compartilhado com os demais hóspedes. O acesso direto de um quarto não o torna privativo.';
  if (language==='fr') common="La terrasse est partagée avec les autres clients. Un accès direct depuis une chambre ne la rend pas privée.";
  const terraceOnly = /\b(?:terraza|terrace|areas comunes)\b/.test(text) && !/\b(?:piso|floor|familiar)\b/.test(text);
  if (terraceOnly) return common + (/areas comunes/.test(text) ? terms.areas : '');
  const active = categories.filter(c => c.is_active !== false);
  const family = /\bfamiliares?\b/.test(text);
  const selected = active.filter(c => {
    if (/\bfamiliar\s*(?:1|uno)\b/.test(text) || /\bfamiliar\s*(?:2|dos)\b/.test(text))
      return c.slug === 'familiar' && /\bfamiliar\s*(?:1|uno)\b/.test(text) || c.slug === 'familiar-2' && /\bfamiliar\s*(?:2|dos)\b/.test(text);
    if (family) return /^familiar(?:-|$)/.test(c.slug);
    if (/\bmatrimonial ejecutiva\b/.test(text)) return c.slug === 'matrimonial-ejecutiva';
    if (/\bmatrimonial(?: estandar)?\b/.test(text)) return c.slug === 'matrimonial';
    if (/\bdoble\b/.test(text)) return c.slug === 'doble';
    if (/\btriple\b/.test(text)) return c.slug === 'triple';
    return true;
  });
  const requestedFloors=[...new Set(mentionedFloors(text).map(f=>f.floor))];
  const floor = requestedFloors.length===1 ? requestedFloors[0] : null;
  const rows = inventory.filter(r => selected.some(c => c.slug === r.category_slug));
  const lines = [];
  for (const category of selected) {
    const units = rows.filter(r => r.category_slug === category.slug && (!floor || Number(r.floor_number) === floor));
    if (floor && !units.length) continue;
    const floors = [...new Set(units.map(r => Number(r.floor_number)).filter(n => Number.isInteger(n) && n > 0))].sort((a,b) => a-b);
    const count = units.reduce((sum,r) => sum + Number(r.room_count || 0), 0);
    const location = floors.length ? floors.map(floor=>roomPreferenceLabel({floor},language)).join(', ') : terms.unknown;
    const facts = [];
    if (units.length && units.every(r => roomFeatures(r).terrace)) facts.push(terms.terrace);
    if (units.length && units.every(r => roomFeatures(r).view === 'sea')) facts.push(terms.sea);
    else if (units.length && units.every(r => roomFeatures(r).view === 'interior')) facts.push(terms.interior);
    lines.push(`${category.name}: ${location}${floor && count ? `; ${count} ${count===1 ? terms.room : terms.rooms}` : ''}${facts.length ? '; '+facts.join('; ') : ''}.`);
  }
  if (!lines.length) lines.push(terms.missing);
  if (family || /terraza|terrace/.test(text)) lines.push(common);
  if (floor) lines.push(terms.availability);
  return lines.join('\n');
}
