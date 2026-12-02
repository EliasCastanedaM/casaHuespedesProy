import { chosenQuotedOption, referencedQuotedOption } from './ai.quote-choice.js';
import { collectCommercialRequests } from './ai.commercial-requests.js';
import { collectRoomPreferences } from '../rooms/roomPreferences.js';

const clean = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[¿?¡!.,]/g,' ').replace(/\s+/g,' ').trim();
const yes = text => /^(?:si|si quiero|si por favor|si correcto|yes|yes please|yes i do|ok|okay|dale|de acuerdo|confirmo)$/.test(clean(text));
const no = text => /^(?:no|no gracias|no thanks|nope)$/.test(clean(text));
export const needsQuoteDialogueHistory = (message,state) => state?.state==='quoted' &&
  Boolean(state.pending_quote_choice || yes(message) || no(message));
const signature = state => JSON.stringify([state.check_in,state.check_out,state.adults,state.children,state.child_ages,state.pets,
  state.room_quantity,state.category_slug,Object.entries(state.room_preferences || {}).sort(),
  state.pricing_quote?.category_slug,state.pricing_quote?.total_amount,
  (state.quote_options || []).map(q=>[q.category_slug,q.total_amount])]);
const withoutPending = state => {const next={...state};delete next.pending_quote_choice;return next;};
const optionsFor = (state,categories) => [...(state.quote_options || []), ...categories
  .filter(c=>!(state.quote_options || []).some(q=>q.category_slug===c.slug))
  .map(c=>({category_slug:c.slug,category_name:c.name}))];

function ask(context, state, option, kind, now) {
  const english = state.language === 'en';
  const question = kind === 'select'
    ? (english ? `Would you like to choose ${option.category_name}?` : `¿Deseas elegir la habitación ${option.category_name}?`)
    : kind === 'cheaper'
      ? (english ? `Would you like me to show you a less expensive alternative to ${option.category_name}?` : `Entiendo. ¿Quieres que te muestre una alternativa más económica a ${option.category_name}?`)
      : (english ? `I cannot confirm ${option.category_name} with those conditions. Would you like me to check another category?` : `No puedo confirmar ${option.category_name} con esas condiciones. ¿Quieres que revise otra categoría?`);
  const draft=withoutPending(state);
  for(const field of ['reservation_offer','guest_reservation_consent','staff_confirmation'])delete draft[field];
  draft.pending_quote_choice={kind,category_slug:option.category_slug,category_name:option.category_name,
    question,binding:signature(draft),expires_at:new Date(now.getTime()+600000).toISOString()};
  return {handled:true,context:{...context,whatsapp_mvp:draft},mode:'quote_choice_clarification',reply:question+' 😊'};
}

export function requestCategoryAlternative(context, state, option, now) {
  const draft=withoutPending({...state,state:'quoted',category_slug:option.category_slug,category_selection_pending:false});
  for (const field of ['pricing_quote','quote_options','reservation_offer','guest_reservation_consent','staff_confirmation']) delete draft[field];
  return ask(context,draft,option,'alternatives',now);
}

function select(context,state,option) {
  const draft=withoutPending({...state,category_slug:option.category_slug,category_selection_pending:false});
  for (const field of ['reservation_offer','guest_reservation_consent','staff_confirmation','price_preference']) delete draft[field];
  return {handled:true,action:'calculate_quote',explicitCategory:true,requestedCategory:option.category_slug,
    context:{...context,whatsapp_mvp:draft},mode:'occupancy_quote'};
}

// These confirmations select a category or request alternatives, never consent
// to booking. A separate freshly calculated offer is still required afterwards.
export function handleQuoteDialogue({message,context={},categories=[],history=[],now=new Date()}) {
  const stored=context.whatsapp_mvp;
  const state=stored?.pricing_quote && stored.room_invitation_sent==null ? {...stored,room_invitation_sent:true} : stored;
  if(state?.state!=='quoted') return null;
  // A named category may arrive together with new commercial conditions or a
  // floor correction. Let the reservation engine collect and revalidate both.
  const commercial=collectCommercialRequests(message);
  if(commercial.larger_category !== undefined || commercial.special_rate_requested !== undefined ||
      collectRoomPreferences(message,state.room_preferences).floor !== state.room_preferences?.floor) return null;
  const pending=state.pending_quote_choice;
  const offered=state.quote_options || [];
  const options=optionsFor(state,categories);
  const latest=[...history].reverse().find(m=>['assistant','admin'].includes(m.author||m.role));
  // Older drafts only stored the sent category question. Recover that choice
  // from the latest, recent assistant question, never from the default quote.
  if(!pending && (yes(message)||no(message)) && (latest?.author||latest?.role)==='assistant' &&
      /^(?:¿Deseas elegir la habitación [^?]+\?|Would you like to choose [^?]+\?)\s*😊?\s*$/i.test(latest.content||'')) {
    const option=referencedQuotedOption(latest.content,options);
    const sent=Date.parse(latest.created_at);
    if(option && yes(message) && Number.isFinite(sent) && sent<=now.getTime() && now.getTime()-sent<=600000)
      return select(context,state,option);
    const draft=withoutPending({...state,category_selection_pending:true});
    for(const field of ['reservation_offer','guest_reservation_consent','staff_confirmation'])delete draft[field];
    return {handled:true,context:{...context,whatsapp_mvp:draft},mode:'room_category_choice',
      reply:state.language==='en'?'Which room category would you like to choose? 😊':'¿Qué categoría de habitación deseas elegir? 😊'};
  }
  if(pending && (yes(message)||no(message))) {
    const option=options.find(q=>q.category_slug===pending.category_slug);
    if(!option || !['select','cheaper','alternatives'].includes(pending.kind) ||
        Date.parse(pending.expires_at)<=now.getTime() || !Number.isFinite(Date.parse(pending.expires_at)) ||
        pending.binding!==signature(state) || (latest && !clean(latest.content).includes(clean(pending.question)))) {
      return {handled:true,context:{...context,whatsapp_mvp:withoutPending(state)},mode:'room_category_choice',
        reply:state.language==='en'?'Which room category would you like to choose? 😊':'¿Qué categoría de habitación deseas elegir? 😊'};
    }
    if(no(message)) {
      if(pending.kind!=='select') return ask(context,withoutPending(state),option,'select',now);
      return {handled:true,context:{...context,whatsapp_mvp:withoutPending(state)},mode:'room_category_choice',
        reply:state.language==='en'?'Which other room category would you prefer? 😊':'¿Qué otra categoría prefieres? 😊'};
    }
    if(pending.kind==='select') return select(context,state,option);
    const draft=withoutPending(state);
    for(const field of ['reservation_offer','guest_reservation_consent','staff_confirmation'])delete draft[field];
    return {handled:true,action:'calculate_quote',cheaper:pending.kind==='cheaper',comparisonCategory:pending.kind==='cheaper'?option.category_slug:null,
      alternativesFor:option.category_name,alternativeCategory:option.category_slug,explicitCategory:false,context:{...context,whatsapp_mvp:draft},mode:'occupancy_quote'};
  }
  const text=clean(message);
  if(/\b(?:compar\w*|diferencia|difference|what if|y si|fechas?|adultos?|children|ninos|mascotas|pets|noches|nights)\b/.test(text)) return null;
  const option=referencedQuotedOption(message,offered)||referencedQuotedOption(message,options);
  const objection=/\b(?:(?:muy|demasiado) (?:car[oa]|costos[oa])|fuera de (?:mi|nuestro) presupuesto|too expensive|very expensive)\b/.test(text) &&
    !/\b(?:no (?:es|esta|resulta|me parece)|not (?:too|very))\b/.test(text);
  const families=offered.filter(q=>/^familiar(?:-|$)/.test(q.category_slug));
  if(!option && families.length>1 && /\bfamiliar\b/.test(text) && !/\bfamiliar\s*(?:1|2|uno|dos)\b/.test(text) &&
      (objection || /^(?:me interesa|me gustaria|prefiero|elijo|quiero)\b/.test(text) || /^(?:la )?familiar$/.test(text))) {
    const draft=withoutPending({...state,category_selection_pending:true});
    for(const field of ['reservation_offer','guest_reservation_consent','staff_confirmation'])delete draft[field];
    return {handled:true,context:{...context,whatsapp_mvp:draft},mode:'room_category_choice',
      reply:`¿Te refieres a ${families.map(q=>q.category_name).join(' o a ')}? 😊`};
  }
  if(option && objection) return ask(context,state,option,'cheaper',now);
  if(/[?¿]/.test(message)) return null;
  if(option && /^(?:me interesa|me gustaria|i am interested|i'm interested)\b/.test(text)) return ask(context,state,option,'select',now);
  const chosen=chosenQuotedOption(message,offered);
  if(chosen) return select(context,state,chosen);
  if(option && /^(?:(?:la|habitacion|categoria|the)\s+)*(?:familiar(?:\s*(?:1|2|uno|dos))?|doble|double|triple|matrimonial(?: ejecutiva| estandar)?)$/.test(text)) return select(context,state,option);
  if(option && /^(?:prefiero|elijo|escojo|quiero(?: reservar)?|me quedo con|i prefer|i choose|i want)\s+(?:(?:la|una|habitacion|categoria|the)\s+)*(?:familiar(?:\s*(?:1|2|uno|dos))?|doble|double|triple|matrimonial(?: ejecutiva| estandar)?)$/.test(text)) return select(context,state,option);
  return null;
}
