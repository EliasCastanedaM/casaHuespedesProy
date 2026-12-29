export const HUMAN_ATTENTION_PHONE = "+51 901 551 287";

export const SPECIFIC_INQUIRY_REPLY =
  "Claro 😊. Pregúntame lo que necesites sobre habitaciones, tarifas, servicios, ubicación o políticas.";

export const HUMAN_ASSISTANCE_OFFER =
  "Claro 😊. Si prefieres atención humana, puedo avisar a un asesor para que continúe contigo por aquí. ¿Deseas que te contacte?";

export const HUMAN_ASSISTANCE_REPLY =
  "¡Listo! 😊 Ya registré tu solicitud.\n\nPuedes dejar tu consulta aquí mismo o contarnos qué problema tuviste. Un asesor de Casa Huéspedes Pimentel te responderá personalmente por este chat.\n\nSi prefieres una atención más rápida, puedes llamar al número oficial del hospedaje: " + HUMAN_ATTENTION_PHONE + ".";

function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();
}

// A mention of a person is not an instruction. Keep the kind of speech act
// separate from authorization, including when the last turn was a menu.
export function contactIntent(message) {
  const text=normalize(String(message||"").replace(/^\s*¿?sí(?=\s|,|$)/iu,"afirmativo").replace(/^\s*si\s*,/i,"afirmativo,"))
    .replace(/\b(?:administrador[ae]?|duen[ao]|encargad[ao])\b/g,"encargado")
    .replace(/\b(?:asesora?|asistente|agente) virtual\b/g,"bot")
    .replace(/\bno (?:quiero|necesito) (?:el |la |un |una )?(?:bot|ia)\b/g,"");
  const decision=kind=>({kind,authorized:kind==="request"});
  const refusal=/\b(?:no (?:busco |estoy interesad[oa] |voy a |quisieramos |queremos |vamos a |me |nos |quiero (?!reservar\b)|quisiera |deseo |necesito |prefiero |hace falta |es necesario |acepto |autorizo |gracias|por ahora)|sin (?:que |hablar|contacto|asesor|atencion)|prefiero (?:seguir|continuar) contigo|tampoco me |no human|pas de conseiller|nao (?:quero|preciso)|ne veux pas|do not |don't )/;
  if(refusal.test(text) || /\b(?:no|tampoco) (?:por favor )?(?:contact|llam|escrib|pas|deriv|transf|comuni)\w*/.test(text))return decision("decline");

  const staff=/\b(?:asesora?|recepcion(?:ista)?|encargado|pepe|persona(?: real)?|human[oa]|agente|alguien|atencion (?:personal(?:izada)?|humana))\b/;
  const inquiry=/\b(?:horarios?|a que hora|cuanto (?:tarda|demora|cuesta|cobra)|es (?:gratis|obligatorio|necesario)|(?:tiene|hay|algun) (?:algun )?(?:costo|cargo)|como (?:funciona|lo solicito|se solicita|(?:puedo )?(?:hablar|contactar))|si (?:necesito|quisiera|quiero) hablar|solo (?:consulto|pregunto|preguntaba|queria saber|quiero saber)|(?:hay|tienen|existe) (?:una? )?(?:asesora?|agente|recepcionista)|(?:puedo|podria) hablar .{0,35}(?:manana|mas tarde))\b/;
  const transfer=/\b(?:pas(?:a|en)me|comuni(?:ca|quen)me|deriv(?:a|en)me|transfier(?:e|an)me|me (?:pasa[ns]?|comunica[ns]?|deriva[ns]?|transfiere[ns]?)|(?:me )?(?:puede[ns]?|podria[ns]?) (?:pasar|comunicar|derivar|transferir)(?:me)?) (?:a |con )?(?:una? |el |la )?(?:asesora?|recepcion(?:ista)?|encargad[ao]|alguien|persona|humano|agente)\b/;
  const callback=/\bque (?:me|nos) (?:llame|escriba|contacte|atienda)n? (?:de |desde )?(?:una? |el |la )?(?:asesora?|recepcion|persona|alguien|humano|encargad[ao])\b/;
  if(foreignRequest(text))return decision("request");
  if(staff.test(text)){
    if(inquiry.test(text) || /\b(?:cuanto vale|es posible saber|pregunto si|que significa|cuantos|como es|que hace|si algun dia|si quisiera|(?:quisiera|quiero|necesito) saber si|si (?:pido|solicito)|que pasa si|es necesario|hay que)\b/.test(text))return decision("information");
    if(/\b(?:pasame|dame|comparteme) (?:el )?(?:numero|contacto|telefono) de pepe\b/.test(text))return decision("request");
    if(transfer.test(text) || callback.test(text))return decision("request");
    if(/(?:^|^(?:hola |por favor )|(?:quiero|quisiera|deseo|necesito|prefiero|puedo|podria|podemos|queremos|me gustaria|busco) )\b(?:hablar|comunicarme|contactar|conversar) (?:directamente )?(?:con |a |al )(?:una? |el |la )?(?:asesora?|persona|humano|agente|recepcion(?:ista)?|encargado|alguien|pepe)\b/.test(text))
      return decision("request");
    if(/^(?:una? |el |la )?(?:asesora? personal|atencion personal(?:izada)?|atencion humana|agente humano)(?: por favor)?$/.test(text))
      return decision("request");
    if(/^(?:mejor |prefiero )?con (?:una? |el |la )?(?:asesora?|persona|humano|agente|recepcionista)(?: por favor| porfa)?$/.test(text))return decision("request");
    if(/\b(?:quiero|quisiera|necesito|deseo|prefiero|me gustaria|podria atenderme) (?:ayuda de )?(?:una? |el |la |al )?(?:asesora?|agente|atencion humana|atencion personal|humano|persona|recepcionista|encargado|pepe)\b/.test(text))return decision("request");
    if(/^(?:una? )?(?:asesora?|persona|humano|agente|recepcion(?:ista)?)(?: por favor)?$/.test(text))return decision("request");
    if(/\b(?:asesora?|recepcionista|atencion humana|agente humano)\b/.test(text))return decision("unclear");
    return decision("none");
  }
  return decision("none");
}

export function isHumanAssistanceRequest(message) {
  return contactIntent(message).authorized;
}

function foreignRequest(text) {
  return [
    /\b(?:i need|i want|i would like) (?:a |an )?(?:human|agent|real person)\b/,
    /\b(?:talk|speak|contact)\b.{0,35}\b(?:human|person|someone|owner|agent)\b/,
    /^(?:human agent|human support|real person)(?: please)?$/,
    /\b(?:falar|parler)\b.{0,35}\b(?:pessoa|humano|personne|quelqu'un|recepcao|reception|conseiller|atendente)\b/,
  ].some((pattern) => pattern.test(text));
}

export function isHumanContactConfirmation(message) {
  return /^(?:si(?: por favor)?|si (?:por favor )?(?:compartelo|dame el numero|pasame el numero)|ok(?:ay)?|claro|dale|por favor|compartelo|pasamelo|(?:dame|pasame|comparteme|brindame) (?:el )?(?:numero|contacto)|(?:numero|contacto)(?: por favor)?|lo prefiero|prefiero (?:una persona|atencion humana|hablar con el)|yes(?: please)?|please|sim(?: por favor)?|oui(?: s il vous plait)?)$/.test(normalize(message));
}

export function isContinueWithAiConfirmation(message) {
  return /^(?:no(?: gracias)?|mejor (?:tu|contigo)|prefiero (?:seguir|continuar) (?:aqui|contigo)|ayudame tu|sigo contigo|continuemos|no quiero (?:el )?(?:numero|contacto))$/.test(normalize(message));
}

export function isSpecificInquiryRequest(message) {
  const text = normalize(message).replace(/^(?:hola|si|claro|bueno)\s+/, "").replace(/\s+por favor$/, "");
  return /^(?:(?:quiero|quisiera|deseo|necesito|me gustaria)\s+)?(?:hablar(?:\s+(?:de|sobre))?|preguntar|consultar|saber)\s+(?:algo|(?:un\s+)?tema)(?:\s+(?:en\s+)?especifico)?$/.test(text) ||
    /^(?:algo(?: en)? especifico|tengo (?:una (?:consulta|pregunta|duda)|algo que (?:preguntar|consultar))|(?:puedo|te puedo) (?:hacer(?:te)? una pregunta|preguntar(?:te)? algo))$/.test(text);
}


export const PRESENCE_REPLY = "¡Aquí estoy! Soy el asesor virtual de Casa Huéspedes 😊. ¿En qué puedo ayudarte?";

// A whole conversational turn checking whether the chat is being attended.
// Explicit requests for a human retain their own contact/consent flow.
export function isConversationPresenceCheck(message) {
  const text = normalize(message).replace(/^(?:hola|buenas|disculpa|disculpe)\s+/, "")
    .replace(/\s+por favor$/, "");
  return /^(?:hey|esta|estas|estan|hay alguien(?: (?:ahi|por ahi|para atender(?:me)?|que (?:me )?pueda atender(?:me)?))?|alguien (?:ahi|me (?:atiende|responde|contesta)|puede atenderme)|(?:estas|estan|sigues|siguen) ahi|(?:me )?(?:atienden|escuchan|leen)|me (?:puedes|pueden) (?:atender|responder)|anyone (?:there|here)|is (?:anyone|someone) (?:there|here)|are you (?:there|still there))$/.test(text);
}


// Booking/availability is a choice, not consent to contact a human.
// The exact offer is persisted as an assistant turn by the Meta outbox.
const reservationChoices = {
  es: "¡Con gusto! 😊 Solo recepción puede verificar la disponibilidad y gestionar tu reserva. Puedo ponerte en contacto con un asesor personal de Casa Huéspedes Pimentel.\n\nSi todavía estás planificando tu estadía, puedo ayudarte por aquí con precios, fotos, habitaciones, recomendaciones y servicios.\n\n¿Cómo prefieres continuar?\n1. Seguir con el asistente virtual.\n2. Hablar con un asesor personal.",
  en: "Of course! 😊 To check availability and make a reservation, I can put you in touch with a personal advisor from Casa Huéspedes Pimentel.\n\nIf you are still planning your stay, I can help here with prices, photos, rooms, recommendations and services.\n\nHow would you prefer to continue?\n1. Continue with the virtual assistant.\n2. Speak with a personal advisor.",
  pt: "Com prazer! 😊 Para consultar disponibilidade e fazer sua reserva, posso colocá-lo em contato com um atendente da Casa Huéspedes Pimentel.\n\nSe ainda está planejando sua estadia, posso ajudar por aqui com preços, fotos, quartos, recomendações e serviços.\n\nComo prefere continuar?\n1. Continuar com o assistente virtual.\n2. Falar com um atendente.",
  fr: "Avec plaisir ! 😊 Pour vérifier la disponibilité et réserver, je peux vous mettre en contact avec un conseiller de Casa Huéspedes Pimentel.\n\nSi vous préparez encore votre séjour, je peux vous aider ici avec les tarifs, les photos, les chambres, les recommandations et les services.\n\nComment souhaitez-vous continuer ?\n1. Continuer avec l’assistant virtuel.\n2. Parler à un conseiller."
};
export const reservationChoiceOffer = (lang="es") => reservationChoices[lang] || reservationChoices.es;
export const reservationContinueReply = (lang="es") => ({
  es:"¡Perfecto! 😊 Sigamos por aquí. Puedo ayudarte a elegir la habitación que mejor se adapte a tu estadía, calcular el precio estimado o compartirte fotos e información. ¿Qué te gustaría saber?",
  en:"Perfect! 😊 I can help you choose a room, estimate your stay or share photos and information. What would you like to know?",
  pt:"Perfeito! 😊 Posso ajudar a escolher um quarto, calcular o valor estimado ou compartilhar fotos e informações. O que gostaria de saber?",
  fr:"Parfait ! 😊 Je peux vous aider à choisir une chambre, estimer le prix du séjour ou partager des photos et des informations. Que souhaitez-vous savoir ?"
})[lang] || SPECIFIC_INQUIRY_REPLY;

export function isReservationContactRequest(message) {
  const t=normalize(message);
  if (!t || t.length>320 || /\b(?:no (?:quiero|deseo|necesito)|sin reservar|solo (?:consulto|quiero informacion)|dont want|do not want|nao (?:quero|preciso)|ne veux pas|vuelos?|pasajes?|restaurantes?|mesas?|taxis?|citas?|entradas?|tesis|tareas?|programacion)\b/.test(t)) return false;
  // Answer ordinary or compound price/service questions through the advisor.
  if (/\b(?:precio[s]?|tarifa[s]?|cuanto|costo[s]?|fotos?|desayuno|mascotas?|servicios?|prices?|rates?|how much|combien|tarifs?|quanto|precos?)\b/.test(t)) return false;
  const question=t.replace(/^(?:hola |buen[ao]s (?:dias|tardes|noches) )+/, "")
    .replace(/^(?:me podrias? decir si |quisiera saber si |quiero saber si )/, "");
  if (/\b(?:hay espacio|queda(?:n)? (?:una? |alguna? )?(?:dobles?|triples?|matrimoniales?|habitaciones?|cuartos?|cupos?)|(?:habitaciones?|cuartos?|dobles?|triples?|matrimoniales?) libres?|(?:me )?(?:separas|apartas|guardas|reservas)|separame|apartame|guardame|reservame|puedes? (?:guardarme|reservarme|apartarme|separarme))\b/.test(question)) return true;
  if (/^(?:quiero disponibilidad|(?:hay|tienes?|tienen|tendras?|tendran) (?:disponibilidad|(?:alguna |una )?(?:habitacion(?:es)?|cuartos?)\b.*\b(?:disponibles?|hoy|manana|para|el dia|del|esta noche)))\b/.test(question)) return true;
  return /^(?:hola )?(?:quiero|quisiera|deseo|necesito|puedo|podemos|me gustaria|vamos a)\s+(?:reservar|hacer (?:una |la )?reserva|separar|bloquear|consultar (?:la )?disponibilidad|saber si (?:hay|tienen) (?:disponibilidad|habitaciones?|cuartos?))\b/.test(t)
    || /^(?:como (?:puedo |podemos |hago para )?(?:reservar|hacer una reserva)|(?:tienen|hay|tendran|quisiera saber si (?:tienen|hay)) (?:disponibilidad|(?:alguna |una |la )?(?:habitaciones?|cuartos?|doble|triple|matrimonial|familiar)\b.*\b(?:disponib\w*|hoy|manana|para|fecha|noche))|consultar disponibilidad|disponibilidad|reservar|hacer una reserva)\b/.test(t)
    || /^(?:i (?:want|would like|need) to (?:book|reserve|check availability)|can i book|how (?:can|do) i book|do you have (?:a |any )?rooms? available|is (?:a |the )?room available)\b/.test(t)
    || /^(?:quero (?:reservar|consultar disponibilidade)|gostaria de reservar|tem disponibilidade|je (?:souhaite|voudrais|veux) (?:reserver|verifier la disponibilite)|avez vous (?:des chambres disponibles|de la disponibilite))\b/.test(t);
}

export function reservationChoiceAction(message, history=[], lang="es") {
  const last=history.at(-1);
  if ((last?.author??last?.role)!=="assistant" || !Object.values(reservationChoices).includes(last.content)) return null;
  const t=normalize(message);
  if (/^(?:1|opcion 1|option 1|opcao 1|(?:seguir|continuar) (?:hablando )?(?:con (?:el |la )?(?:asistente virtual|asesor virtual|ia|bot)|contigo|aqui)|(?:el |la )?(?:asistente virtual|asesor virtual|ia|bot)|quiero (?:seguir|continuar) (?:contigo|con (?:el |la )?(?:asistente virtual|ia|bot))|continue with the virtual assistant|continuar com o assistente virtual|continuer avec l’assistant virtuel)(?: por favor)?$/.test(t) || isContinueWithAiConfirmation(message)) return "ai";
  if (/^(?:2|opcion 2|option 2|opcao 2|(?:el |un )?asesor(?:a)? personal|personal advisor|atendente|conseiller|hablar con un asesor personal|speak with a personal advisor|falar com um atendente|parler a un conseiller)(?: por favor)?$/.test(t) || isHumanAssistanceRequest(message)) return "human";
  if (isHumanContactConfirmation(message) || /^(?:si quiero|yes i do|sim quero|oui je veux)$/.test(t)) return "clarify";
  return null;
}
