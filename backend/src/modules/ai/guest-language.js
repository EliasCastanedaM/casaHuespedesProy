import { welcomeLinks } from "./ai.welcome-links.js";
// Only read guest turns when resolving short follow-ups.
function detect(value) {
  const t = String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  if (/\b(?:bonjour|bonsoir|salut|merci|je|nous|oui|avez|quels?|quelles?|combien|reserver|francais|tarifs?|hebergement|j’ai|enfants?|chambres?|nuits?|personnes?|parler|voudrais|dejeuner|piscine|disponibilite|s il vous plait|envoyez|avec)\b/.test(t.replace(/\bque\b/g,""))) return "fr";
  if (/\b(?:ola|bom dia|boa tarde|boa noite|sim|nao|quero|gostaria|falar|pessoas?|quartos?|voces?|atendente|portugues|diarias?|custa|hospedagem|tem|cafe da manha|quais|obrigad[oa]|preciso|noites?|disponibilidade|criancas?|quanto|piscina disponivel)\b/.test(t)) return "pt";
  if (/\b(?:hello|hi|hey there|good morning|good evening|i|we|can you|could you|do you|have|is it|is there|are there|what|how|which|air condition|swimming pool|breakfast|and the|services|amenities|rooms?|beds?|speak|human|help|someone|please|send|thanks|yes|nights?|guests?|availability|check in|prices?|rates?|book|children|adults|double|with)\b/.test(t)) return "en";
  if (/\b(?:noches?|personas?|saldria|hospedarme|hospedarse|hola|buenas|buenos|quiero|quisiera|necesito|deseo|tienen|hay|que|desayuno|cuanto|incluido|gratis|habitacion(?:es)?|gracias|asesor|recepcion|humano|hablar|si|servicios|tarifas|precios|donde|como)\b/.test(t)) return "es";
}
export function guestLanguage(message, history=[]) {
  const current = detect(message);
  if(current) return current;
  for(const row of [...history].reverse()){
    if(row.author!=="client" && row.role!=="user") continue;
    const lang=detect(row.content);
    if(lang)return lang;
  }
  return "es";
}

const messages={
 en:{
  welcome:"Hello! 👋 Welcome to Casa Huéspedes Pimentel. 🌊☀️\n\nIt's lovely to have you here! I'm your virtual assistant and I'd be happy to help you plan your stay in Pimentel.\n\nI can help with rooms, prices, photos, our PDF brochure, services, hotel policies, directions and local attractions.\n\nIf you'd like to check availability or book, I can connect you with a personal advisor.\n\nHow can I help you today? 😊"+welcomeLinks("en"),
  human:"Of course! 😊 An advisor from Casa Huéspedes Pimentel will contact you here in a few minutes. For faster assistance, call our official number at +51 901 551 287.",
  pdf:"Here is our Casa Huéspedes Pimentel brochure. 🌊",
  scope:"I can help with the hotel and places to visit in Pimentel and Lambayeque. 😊",
  presence:"I’m here! 😊 How can I help you?",
  text:"Please send your question as a text message. 😊",
  manual:"Our staff can review your request here. No booking or payment has been confirmed. 😊",
  error:"I can’t verify that right now. You can ask for a staff member here. 😊",
  ask:"To prepare your request, please provide ",
  fields:["your room preference (or “no preference”)","check-in and check-out dates","adults and children with ages","the children’s ages"],
  labels:["Your request","Room","Dates","Guests","Preferences"],
  invite:"Would you like our staff to check availability? Reply “Yes, I do” to send your request. 😊",
  soft:"You can say “I want to check availability” to request a review.",
  sent:"Your request has been sent to our team. 😊",
  registered:"We’ve recorded your request for review. This does not confirm a reservation. 😊",
  declined:"Of course. You can keep asking about the hotel. 😊"
 },
 pt:{
  welcome:"Olá! 👋 Boas-vindas à Casa Huéspedes Pimentel. 🌊☀️\n\nQue bom ter você aqui! Sou seu assistente virtual e ficarei feliz em ajudar a planejar sua estadia em Pimentel.\n\nPosso ajudar com quartos, preços, fotos, nossa revista em PDF, serviços, regras, localização e atrações turísticas.\n\nSe quiser consultar disponibilidade ou fazer uma reserva, posso colocar você em contato com um atendente.\n\nComo posso ajudar hoje? 😊"+welcomeLinks("pt"),
  human:"Claro! 😊 Em alguns minutos, um atendente da Casa Huéspedes Pimentel entrará em contato por aqui. Para atendimento mais rápido, ligue para o número oficial +51 901 551 287.",
  pdf:"Aqui está a revista da Casa Huéspedes Pimentel. 🌊",
  scope:"Posso ajudar com o hotel e atrações em Pimentel e Lambayeque. 😊",
  presence:"Estou aqui! 😊 Como posso ajudar?",
  text:"Envie sua pergunta por mensagem de texto, por favor. 😊",
  manual:"Nossa equipe pode analisar seu pedido por aqui. Nenhuma reserva ou pagamento foi confirmado. 😊",
  error:"Não consegui verificar essa informação agora. Pode solicitar um atendente por aqui. 😊",
  ask:"Para preparar a solicitação, informe ",
  fields:["o quarto desejado (ou “sem preferência”)","as datas de entrada e saída","quantos adultos e crianças e as idades","as idades das crianças"],
  labels:["Sua solicitação","Quarto","Datas","Hóspedes","Preferências"],
  invite:"Deseja que nossa equipe verifique a disponibilidade? Responda “Sim, quero” para enviar a solicitação. 😊",
  soft:"Pode dizer “Quero consultar disponibilidade” para solicitar uma análise.",
  sent:"Sua solicitação foi enviada à nossa equipe. 😊",
  registered:"Registramos sua solicitação para análise. Isso não confirma uma reserva. 😊",
  declined:"Claro. Pode continuar perguntando sobre a hospedagem. 😊"
 },
 fr:{
  welcome:"Bonjour ! 👋 Bienvenue à Casa Huéspedes Pimentel. 🌊☀️\n\nQuel plaisir de vous accueillir ! Je suis votre assistant virtuel et je serai ravi de vous aider à organiser votre séjour à Pimentel.\n\nJe peux vous renseigner sur les chambres, les tarifs, les photos, notre brochure PDF, les services, le règlement, l’accès et les visites.\n\nPour vérifier la disponibilité ou réserver, je peux vous mettre en contact avec un conseiller.\n\nComment puis-je vous aider aujourd’hui ? 😊"+welcomeLinks("fr"),
  human:"Bien sûr ! 😊 Un conseiller de Casa Huéspedes Pimentel vous contactera ici dans quelques minutes. Pour une réponse plus rapide, appelez notre numéro officiel au +51 901 551 287.",
  pdf:"Voici la brochure de Casa Huéspedes Pimentel. 🌊",
  scope:"Je peux vous renseigner sur l’hôtel et les visites à Pimentel et Lambayeque. 😊",
  presence:"Je suis là ! 😊 Comment puis-je vous aider ?",
  text:"Veuillez envoyer votre question par écrit. 😊",
  manual:"Notre équipe peut examiner votre demande ici. Aucune réservation ni aucun paiement n’a été confirmé. 😊",
  error:"Je ne peux pas vérifier cette information pour le moment. Vous pouvez demander un conseiller ici. 😊",
  ask:"Pour préparer votre demande, veuillez indiquer ",
  fields:["la chambre souhaitée (ou « sans préférence »)","vos dates d’arrivée et de départ","le nombre d’adultes et d’enfants et leurs âges","l’âge des enfants"],
  labels:["Votre demande","Chambre","Dates","Voyageurs","Préférences"],
  invite:"Souhaitez-vous que notre équipe vérifie les disponibilités ? Répondez « Oui, je veux » pour envoyer la demande. 😊",
  soft:"Vous pouvez écrire « Je souhaite vérifier la disponibilité » pour demander une vérification.",
  sent:"Votre demande a été envoyée à notre équipe. 😊",
  registered:"Nous avons enregistré votre demande pour examen. Cela ne confirme pas une réservation. 😊",
  declined:"Bien sûr. Vous pouvez continuer à poser vos questions sur l’hôtel. 😊"
 }
};
export const localized=(lang,key,fallback)=>messages[lang]?.[key] ?? fallback;
export const variants=key=>Object.values(messages).map(m=>m[key]);
