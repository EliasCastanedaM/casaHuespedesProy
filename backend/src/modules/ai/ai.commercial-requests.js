// Request limits are independent of physical room capacity. Large groups are
// retained for human review and can never authorize a single-room booking.
export const MAX_REQUEST_GUESTS = 100;
const clean = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function groupDistributionUnderstanding(message,state={}) {
  if(!(Number(state.total_guests)>=8) || !['collecting','quoted','handoff'].includes(state.state) || /[¿?]/.test(message))return null;
  const text=clean(message).replace(/[.!;,]/g,' ').replace(/\s+/g,' ').trim();
  const answer=/^(?:sin preferencia|no tenemos preferencia|no preference|sem preferencia|pas de preference)(?: para (?:distribuirnos|la distribucion))?(?: (?:(?:queremos|necesitamos|solicitamos) )?(?:una )?cotizacion por (?:persona|categoria|tipo de habitacion))?$/;
  if(!answer.test(text))return null;
  const collected=collectCommercialRequests(message,state);
  return {intent:'details',fields:{group_distribution:collected.group_distribution,
    ...(collected.group_pricing_basis?{group_pricing_basis:collected.group_pricing_basis}:{})}};
}

export function collectCommercialRequests(message, previous = {}) {
  const text = clean(message), next = { ...previous };
  const affirmative = !/[¿?]/.test(text) || /\b(?:quiero|quisiera|prefiero|necesito|busco|queremos|nos gustaria|i want|we want|would like)\b/.test(text);
  if (affirmative && /\b(?:mas (?:grande|amplia|espacio)|mayor espacio|bigger room|larger room|more space)\b/.test(text)) next.larger_category = true;
  if (/\b(?:ya no quiero|no necesito)\b.{0,25}\b(?:mas grande|mas amplia|mas espacio)\b/.test(text)) next.larger_category = false;
  if (/\b(?:precio (?:especial|intermedio|negociado)|tarifa (?:especial|intermedia|negociada)|descuento|special (?:rate|price)|discount)\b/.test(text) && affirmative) next.special_rate_requested = true;
  if (/\b(?:sin descuento|sin precio especial|no necesito descuento)\b/.test(text)) next.special_rate_requested = false;
  if (Number(next.total_guests || 0) >= 8) {
    if (/\b(?:por persona|per person)\b/.test(text)) next.group_pricing_basis = 'per_person';
    else if (/\b(?:por (?:categoria|tipo de habitacion)|per category)\b/.test(text)) next.group_pricing_basis = 'per_category';
    if (/\b(?:sin preferencia|no tenemos preferencia|no preference|sem preferencia|pas de preference|aucune preference|ustedes (?:distribuyan|distribuyen)|como ustedes recomienden)\b/.test(text)) next.group_distribution = 'Sin preferencia de distribución';
    else {
      const distribution = String(message).match(/(?:\b(?:queremos|preferimos|necesitamos)\s+)?\b(?:\d{1,2}\s+(?:habitaciones?\s+)?(?:dobles?|triples?|familiares?|matrimoniales?))\b[^.!?\n]{0,180}/i)?.[0];
      if (distribution && !/https?:|www\.|S\/|\$|@/i.test(distribution)) next.group_distribution = distribution.trim();
    }
  }
  return next;
}

export function commercialReviewOffer(state, language = 'es') {
  if (language === 'pt') return state.special_rate_requested
    ? 'Um preço especial precisa da aprovação da nossa equipe; não posso prometer desconto nem preço intermediário.'
    : `Para seu grupo de ${state.total_guests} pessoas, nossa equipe precisa confirmar disponibilidade, distribuição e orçamento. Ainda não há tarifa de grupo confirmada.`;
  if (language === 'fr') return state.special_rate_requested
    ? "Un tarif spécial nécessite l'approbation de notre équipe ; je ne peux promettre ni réduction ni prix intermédiaire."
    : `Pour votre groupe de ${state.total_guests} personnes, notre équipe doit confirmer les disponibilités, la répartition et le devis. Aucun tarif de groupe n'est encore confirmé.`;
  if (language === 'en') return state.special_rate_requested
    ? 'Our team must approve a special rate; I cannot promise a discount or an intermediate price.'
    : `For your group of ${state.total_guests} guests, our team must confirm availability, room allocation and the quotation. No group rate has been confirmed.`;
  return state.special_rate_requested
    ? 'El precio especial debe aprobarlo nuestro equipo; no puedo prometer un descuento ni un precio intermedio.'
    : `Para tu grupo de ${state.total_guests} personas, nuestro equipo debe confirmar disponibilidad, distribución y cotización. Todavía no hay una tarifa grupal confirmada.`;
}
