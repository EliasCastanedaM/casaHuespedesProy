const clean=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/[^\p{L}\p{N}\s']/gu,' ').replace(/\s+/g,' ').trim();
const thanks='(?:(?:muchas )?gracias(?: por (?:la informacion|tu ayuda|todo))?|thanks(?: for (?:the information|your help))?|thank you|obrigad[oa]|merci)';
const pause='(?:lo pensare|lo voy a pensar|voy a pensarlo|dejame pensarlo|por ahora no|no por ahora|no gracias|no quiero reservar(?: (?:ahora|por ahora))?|no esta bien por ahora|esta bien por ahora|nada(?: gracias)? estoy bien|nada por ahora|eso es todo|(?:i will|i\'ll) think about it|not now|no thanks|nothing i am fine|vou pensar|por enquanto nao|je vais y reflechir|pas maintenant)';
const wholePause=new RegExp('^(?:'+thanks+'|(?:'+thanks+' )?'+pause+'(?: '+thanks+')?)$');

// Whole-message recognition: a courtesy followed by a question or correction
// still reaches the normal hotel flow. A bare "no" remains a structured answer.
export function isConversationPause(message) { return wholePause.test(clean(message)); }

export function handleConversationPause({message,context={}}) {
  if(!isConversationPause(message)) return null;
  const previous=context.whatsapp_mvp;
  if(previous?.pending_quote_choice && /^(?:no gracias|no thanks)$/.test(clean(message)))return null;
  const language=/\b(?:thanks|thank you|think about it|not now|no thanks)\b/.test(clean(message))?'en':previous?.language||'es';
  let next=context;
  if(previous && ['collecting','quoted','browsing'].includes(previous.state) && !previous.booking?.id) {
    const draft={...previous,state:'browsing',conversation_paused:true};
    // The first item of a displayed list was never the guest's selection.
    if(previous.category_selection_pending)delete draft.category_slug;
    for(const key of ['awaiting','pending_quote_choice','pending_proposal','reservation_offer','guest_reservation_consent','staff_confirmation'])delete draft[key];
    next={...context,whatsapp_mvp:draft};
  }
  const reply=({es:'Claro 😊. Tómate tu tiempo; cuando decidas, podemos continuar.',
    en:'Of course 😊. Take your time; we can continue whenever you decide.',
    pt:'Claro 😊. Pense com calma; podemos continuar quando decidir.',
    fr:'Bien sûr 😊. Prenez votre temps ; nous pourrons continuer quand vous le souhaiterez.'})[language];
  return {handled:true,context:next,reply:reply||'Claro 😊. Cuando lo necesites, aquí estaré.',mode:'conversation_paused'};
}
