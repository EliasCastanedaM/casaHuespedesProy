export const HUMAN_ATTENTION_PHONE = "+51 901 551 287";

export const SPECIFIC_INQUIRY_REPLY =
  "Claro 😊. Pregúntame lo que necesites sobre habitaciones, tarifas, servicios, ubicación o políticas.";

export const HUMAN_ASSISTANCE_OFFER =
  "Claro 😊. Si prefieres atención humana, puedo avisar a un asesor para que continúe contigo por aquí. ¿Deseas que te contacte?";

export const HUMAN_ASSISTANCE_REPLY =
  "¡Listo! 😊 Ya registré tu solicitud.\n\nPuedes dejar tu consulta aquí mismo o contarnos qué problema tuviste. En unos minutos, un asesor de Casa Huéspedes Pimentel te responderá personalmente por este chat.\n\nSi prefieres una atención más rápida, puedes llamar al número oficial del hospedaje: " + HUMAN_ATTENTION_PHONE + ".";

function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();
}

export function isHumanAssistanceRequest(message) {
  const text = normalize(message);
  if (/\b(?:no (?:quiero|necesito|deseo|busco|prefiero|me interesa)|sin|nao (?:quero|preciso)|(?:don't|do not) (?:want|need)|ne veux pas)\b.{0,36}\b(?:atencion humana|atencion personal(?:izada)?|human[oa]?|asesor|agente|recepcion(?:ista)?|persona|pessoa|personne|agent|personal|alguien|pepe)\b/.test(text)
      && !/\bno (?:quiero|necesito) (?:la |una )?(?:ia|bot|asistente virtual)\b/.test(text)) return false;
  if (/^no (?:quiero|necesito|deseo|busco)\s+(?:(?:hablar con|contactar a)\s+)?(?:(?:un|una|el|la|al)\s+)?(?:humano|asesor|persona|recepcionista)\b/.test(text)) return false;
  if (/\b(?:no (?:me )?(?:pases|derives|comuniques)|no (?:hace falta|es necesario)|no human (?:help|support)|pas de conseiller)\b/.test(text)) return false;
  return [
    /\b(?:pasame|comunicame|derivame|transfiereme)\s+(?:a |con )?(?:un |una |la |el )?(?:persona|humano|asesora?|recepcion|agente)\b/,
    /\b(?:hablar|comunicar(?:me)?|contactar(?:me)?|llamar)\b.{0,40}\b(?:persona|personal|alguien|humano|asesor[a]?|agente|recepcion(?:ista)?|administrador|dueno|pepe)\b/,
    /\b(?:asesor|agente|atencion|soporte)\s+(?:human[oa]|personal(?:izada)?)\b/,
    /\b(?:necesito|quiero|prefiero|quisiera|deseo|me gustaria)\s+(?:que me atienda\s+)?(?:(?:un|una|el|la|al)\s+)?(?:persona|humano|asesora?|agente|recepcion(?:ista)?|administrador|dueno|pepe)\b/,
    /\bnecesito\s+ayuda\s+de\s+(?:una\s+)?persona\b/,
    /^(?:un )?(?:asesora?|agente|humano|recepcion(?:ista)?)(?: por favor)?$/,
    /\b(?:numero|contacto|telefono)\b.{0,35}\b(?:pepe|dueno|asesor|humano|persona)\b/,
    /\b(?:i need|i want|i would like) (?:a |an )?(?:human|agent|real person)\b/,
    /\b(?:talk|speak|contact)\b.{0,35}\b(?:human|person|someone|owner|agent)\b/,
    /\b(?:human agent|human support|real person)\b/,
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
