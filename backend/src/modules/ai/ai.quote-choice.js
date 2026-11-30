const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

export function referencedQuotedOption(message, options = []) {
  const text=normalized(message),families=options.filter(q=>/^familiar(?:-|$)/.test(q.category_slug));
  const matches=options.filter(q=>{
    const slug=q.category_slug;
    if(slug==='familiar')return /\bfamiliar\s*(?:1|uno)\b/.test(text) || families.length===1 && /\bfamiliar\b/.test(text) && !/\bfamiliar\s*(?:2|dos)\b/.test(text);
    if(slug==='familiar-2')return /\bfamiliar\s*(?:2|dos)\b/.test(text) || families.length===1 && /\bfamiliar\b/.test(text) && !/\bfamiliar\s*(?:1|uno)\b/.test(text);
    if(slug==='matrimonial')return /\bmatrimonial(?: estandar)?\b/.test(text) && !/\bmatrimonial ejecutiva\b/.test(text);
    if(slug==='matrimonial-ejecutiva')return /\bmatrimonial ejecutiva\b/.test(text);
    if(slug==='doble')return /\b(?:doble|double)\b/.test(text);
    if(slug==='triple')return /\btriple\b/.test(text);
    return q.category_name && text===normalized(q.category_name);
  });
  return matches.length===1?matches[0]:null;
}

// Only a choice referring to the displayed options may select a category.
export function chosenQuotedOption(message, options = []) {
  if (!Array.isArray(options) || !options.length) return null;
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const text = normalize(message).replace(/[¿?¡!.,]/g, ' ').replace(/\s+/g, ' ').trim();
  const numbered = text.match(/^(?:opcion\s*)?([1-3])$/) ||
    text.match(/^(?:prefiero|elijo|escojo|quiero|me quedo con)\s+(?:la\s+)?(?:opcion\s+)?([1-3])$/);
  if (numbered) return options[Number(numbered[1]) - 1] || null;
  const ordinal = text.match(/^(?:(?:prefiero|elijo|escojo|quiero|me quedo con)\s+)?(?:la\s+)?(primera|segunda|tercera)(?:\s+opcion)?$/);
  if (ordinal) return options[['primera', 'segunda', 'tercera'].indexOf(ordinal[1])] || null;
  const affirmative = /^(?:prefiero|elijo|escojo|me quedo con|quiero(?: reservar)?|me interesa)\b/.test(text);
  const matches = options.filter(option => {
    const name = normalize(option.category_name).trim();
    return name && (text === name || text === 'la ' + name || affirmative && text.includes(name));
  });
  return matches.length === 1 ? matches[0] : null;
}
