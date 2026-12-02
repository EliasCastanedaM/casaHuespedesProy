import { MAX_REQUEST_GUESTS, collectCommercialRequests, commercialReviewOffer, groupDistributionUnderstanding } from "./ai.commercial-requests.js";
import { staySummaryFields, formatStaySummary } from './ai.stay-summary.js';
import { childAgeAnswer } from "./ai.child-age-answer.js";
import { reservationOfferQuestion, reservationInterestReply } from "./ai.reservation-consent.js";
import { guestComposition, categoryBedPlan, minimumRequiredBedPlaces, CHILD_POLICY_VERSION, CHILD_NIGHTLY_SUPPLEMENT } from '../rooms/guestComposition.js';
import { collectRoomPreferences, roomPreferenceLabel } from "../rooms/roomPreferences.js";
import { randomUUID } from "node:crypto";
import { appendRoomInvitation } from "./ai.room-invitation.js";
import { applyBookingUnderstanding } from "./ai.booking-understanding.js";
import { chosenQuotedOption } from "./ai.quote-choice.js";
import { handleQuoteDialogue } from './ai.quote-dialogue.js';
import { handleConversationPause } from './ai.conversation-pause.js';
import { hasOccupancyRates, acceptsQuote, isCheaperRequest } from "./ai.occupancy-pricing.js";

// Flujo global progresivo de atención y reservas. La disponibilidad y el importe requieren aprobación humana;
// después de esa aprobación, el backend registra la reserva y procesa el método de pago elegido.
// La clave whatsapp_mvp se conserva solo por compatibilidad con chats guardados.
const MENU = "También puedo ayudarte con: 1) Habitaciones y tarifas 2) Servicios 3) Ubicación y cómo llegar 4) Políticas y preguntas frecuentes 5) Reserva.";

// Conserva borradores y reservas de la implementación anterior sin considerar
// una consulta de stock antigua como aprobación humana del nuevo flujo.
export function globalReservationContext(context = {}) {
  if (context.whatsapp_mvp || !context.intent_id) return context;
  const completed = Boolean(context.booking?.id);
  return {
    ...context,
    whatsapp_mvp: {
      state: completed
        ? (context.booking.status === "confirmed" ? "confirmed" : context.state === "payment_reported" ? "payment_reported" : "booked")
        : "browsing",
      intent_id: context.intent_id,
      check_in: context.check_in || undefined,
      check_out: context.check_out || undefined,
      total_guests: context.guests_count || undefined,
      category_slug: context.category_slug || undefined,
      preferences: context.special_requests || undefined,
      customer_name: context.customer?.full_name || undefined,
      customer_phone: context.customer?.phone || undefined,
      customer_email: context.customer?.email || undefined,
      ...(completed ? { booking: context.booking, payment_method: "culqi_link" } : {}),
    },
  };
}

function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function detectLanguage(message, prior = "es") {
  const t = normalize(message);
  if (/\b(?:hello|hi|i want|i would|book a|booking|check.in|check.out|adults|children|kids|pets|people|nights)\b/.test(t)) return "en";
  if (/\b(?:ola|bom dia|boa tarde|quero|reservar um|adultos|criancas|cachorro|noites|hospedes)\b/.test(t) && /\b(?:ola|quero|criancas|cachorro|noites|hospedes)\b/.test(t)) return "pt";
  if (/\b(?:bonjour|bonsoir|je voudrais|reserver|chambre|enfants|nuits)\b/.test(t)) return "fr";
  if (/\b(?:hola|buenas|quiero|quisiera|reservar|habitacion|ninos|mascotas|personas)\b/.test(t)) return "es";
  return prior;
}

export function isRoomRecommendationInquiry(message) {
  const text=normalize(message);
  return /\b(?:recomiend\w*|recomendacion|recommend\w*)\b/.test(text) &&
    /\b(?:habitacion|habitaciones|hotel|alojamiento|hospedaje|adultos?|nin[oa]s?|personas?|pareja|room|rooms|adults?|children)\b/.test(text);
}
function reservationIntent(text) {
  return /\b(?:reservar|reserva|separar|apartar|book|booking|reservation|reserve|reservar|reserva|reserver|reservation)\b/.test(text) &&
    !/\b(?:cancelar|cancel|anular|modificar|change|cambiar)\b/.test(text);
}

function isExplicitNewReservation(message) {
  const text = normalize(message).replace(/[¿?¡!.,]/g, " ").replace(/\s+/g, " ").trim();
  const phrase = /\b(?:(?:nueva|otra) reserva(?:cion)?|(?:new|another) (?:booking|reservation)|(?:nova|outra) reserva|(?:nouvelle|autre) reservation)\b/;
  if (!phrase.test(text) || !reservationIntent(text)) return false;
  if (/\b(?:modificar|cambiar|corregir|editar|actualizar|modify|change|edit|alterar|modifier|changer)\b/.test(text)) return false;
  if (/\b(?:no (?:quiero|deseo|necesito|es)|do not want|don'?t want|not a|nao quero|pas de)\b.{0,25}\b(?:(?:nueva|otra|new|another|nova|outra|nouvelle|autre))\b/.test(text)) return false;
  // An explicit new stay clears only the conversation draft. Existing bookings
  // in the database are never cancelled or modified by this transition.
  return /^(?:(?:una|otra|a|une) )?(?:(?:nueva|otra) reserva(?:cion)?|(?:new|another) (?:booking|reservation)|(?:nova|outra) reserva|(?:nouvelle|autre) reservation)(?: please| por favor)?$/.test(text) ||
    /\b(?:quiero|quisiera|deseo|necesito|hacer|iniciar|crear|empezar|i want|i would like|start|make|create|quero|gostaria|je veux|je voudrais|faire)\b/.test(text);
}

// A fresh booking request starts with no old occupants, independently of how
// its dates are phrased. This boundary runs before model interpretation.
function startsIndependentReservation(message, context = {}) {
  const normalizedMessage = normalize(message);
  const standaloneReservation = /^(?:(?:quiero|quisiera|deseo|necesito)\s+reservar)(?:\s+por favor)?[.! ]*$/i.test(normalizedMessage);
  // «quiero reservar» inicia una solicitud nueva; una afirmación explícita
  // como «sí quiero reservar» conserva únicamente la oferta vigente.
  if (!context?.whatsapp_mvp || !reservationIntent(normalizedMessage)) return false;
  if (!standaloneReservation && acceptsQuote(message)) return false;
  if (isExplicitNewReservation(message)) return true;
  const text = normalize(message);
  if (/\b(?:continuar|seguir|retomar|modificar|cambiar|corregir|editar|actualizar|agregar|añadir|ahora somos|continue|resume|modify|change|edit|update|add)\b/.test(text)) return false;
  if (/\b(?:no quiero|no deseo|no necesito|do not want|don't want|nao quero)\b/.test(text)) return false;
  if (/\b(?:mi reserva|my booking|my reservation|la misma reserva|esa reserva|esta reserva|esa habitacion|esa opcion)\b|\breservar\s+(?:esa|esta|la primera|la segunda|la tercera|la que)\b/.test(text)) return false;
  // A bare intention can continue the current exchange; a request with details
  // starts independently unless it explicitly refers to the current request.
  return /\b(?:quiero|quisiera|deseo|necesito|me gustaria|i want|i would like|i'd like|quero|gostaria|je veux|je voudrais)\b.{0,70}\b(?:reservar|reserva|book|booking|reservation|reserver)\b/.test(text)
    || /^(?:(?:una|a|une)\s+)?(?:reservar|reserva|book|booking|reserver|reservation)\s+\S/.test(text);
}

export function reservationContextForMessage(message, context = {}) {
  // "Quiero reservar" inicia una nueva solicitud. Solo "sí quiero" puede
  // aceptar una oferta vigente sin importar huéspedes de estancias anteriores.
  const standaloneReservation = /^(?:(?:quiero|quisiera|deseo|necesito)\s+reservar)(?:\s+por favor)?[.! ]*$/i.test(normalize(message));
  if (context.whatsapp_mvp?.state === "quoted" && acceptsQuote(message) && !standaloneReservation) return context;
  return isExplicitNewReservation(message) || startsIndependentReservation(message, context) ? {} : (context || {});
}

export function isAssistantMenuRequest(message) {
  const cleaned = normalize(message).replace(/[¿?¡!.,]/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:menu|opciones|opcoes|options|choix|mostrar menu|ver menu|show menu|show me the menu|que opciones hay|que opciones hay en el menu|cuales son las opciones|que opciones tienes|what are the options|me muestras el menu|me das el menu)$/.test(cleaned);
}

const NUMBER_WORDS = Object.freeze({
  cero: 0, zero: 0,
  un: 1, uno: 1, una: 1, one: 1, um: 1, uma: 1, une: 1,
  dos: 2, two: 2, dois: 2, duas: 2, deux: 2,
  tres: 3, three: 3, trois: 3,
  cuatro: 4, four: 4, quatre: 4,
  cinco: 5, five: 5, cinq: 5,
  seis: 6, six: 6,
  siete: 7, seven: 7, sete: 7, sept: 7,
  ocho: 8, eight: 8, oito: 8, huit: 8,
  nueve: 9, nine: 9, nove: 9, neuf: 9,
  diez: 10, ten: 10, dez: 10, dix: 10,
  once: 11, eleven: 11, onze: 11,
  doce: 12, twelve: 12, doze: 12, douze: 12,
  trece: 13, thirteen: 13, treize: 13,
  catorce: 14, fourteen: 14, quatorze: 14,
  quince: 15, fifteen: 15, quinze: 15,
  dieciseis: 16, sixteen: 16, dezesseis: 16, seize: 16,
  diecisiete: 17, seventeen: 17,
  dieciocho: 18, eighteen: 18, dezoito: 18,
  diecinueve: 19, nineteen: 19, dezenove: 19,
  veinte: 20, twenty: 20, vinte: 20, vingt: 20,
  veintiuno: 21, veintiun: 21, veintiuna: 21,
  veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  treinta: 30, cuarenta: 40, forty: 40, quarante: 40, quarenta: 40,
  ...Object.fromEntries([1,2,3,4,5,6,7,8,9].map((n,i) => ["treinta y "+["uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve"][i],30+n]))
});

const COUNT_WORD_PATTERN = Object.keys(NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const COUNT_TOKEN_PATTERN = "(?:\\d{1,3}|" + COUNT_WORD_PATTERN + ")";
const ADULT_WORDS = "adultos?|adults?|adultes?";
const CHILD_WORDS = "nin[oa]s?|ninos?|children|kids?|criancas?|enfants?|filhos?";
const TOTAL_WORDS = "personas?|huespedes?|guests?|people|pessoas?|hospedes?";
const PET_WORDS = "mascotas?|perros?|gatos?|pets?|dogs?|cats?|cachorros?|animais?";

function parseCountToken(value) {
  const token = normalize(value);
  if (Object.hasOwn(NUMBER_WORDS, token)) return NUMBER_WORDS[token];
  if (/^\d{1,3}$/.test(token) && Number(token) <= MAX_REQUEST_GUESTS) return Number(token);
  return null;
}

function limaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  return {
    year,
    iso: String(year) + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0"),
  };
}

function datePartsToIso(day, month, year) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCDate() !== day ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCFullYear() !== year
  ) return null;
  return String(year) + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}

function addIsoYear(value) {
  const [year, month, day] = value.split("-").map(Number);
  return datePartsToIso(day, month, year + 1);
}

function parseDateToken(token, now = new Date()) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(token)) {
    const [year, month, day] = token.split("-").map(Number);
    return { value: datePartsToIso(day, month, year), explicitYear: true };
  }

  const parts = token.split(/[/-]/).map(Number);
  if (parts.length < 2 || parts.length > 3) return null;
  const [day, month] = parts;
  const today = limaToday(now);
  const explicitYear = parts.length === 3;
  let year = explicitYear ? (parts[2] < 100 ? parts[2] + 2000 : parts[2]) : today.year;
  let value = datePartsToIso(day, month, year);
  if (!value) return null;

  // Si no se indicó año, se interpreta como la próxima fecha futura en Perú.
  if (!explicitYear && value < today.iso) {
    year += 1;
    value = datePartsToIso(day, month, year);
  }
  return { value, explicitYear };
}

const MONTH_NUMBERS = Object.freeze({
  enero: 1, january: 1, janeiro: 1, janvier: 1, jan: 1, ene: 1,
  febrero: 2, february: 2, fevereiro: 2, fevrier: 2, feb: 2, fev: 2,
  marzo: 3, march: 3, marco: 3, mars: 3, mar: 3,
  abril: 4, april: 4, avril: 4, abr: 4, apr: 4, avr: 4,
  mayo: 5, may: 5, maio: 5, mai: 5,
  junio: 6, june: 6, junho: 6, juin: 6, jun: 6,
  julio: 7, july: 7, julho: 7, juillet: 7, jul: 7,
  agosto: 8, august: 8, aout: 8, ago: 8, aug: 8,
  septiembre: 9, setiembre: 9, september: 9, setembro: 9, septembre: 9, sep: 9, set: 9,
  octubre: 10, october: 10, outubro: 10, octobre: 10, oct: 10,
  noviembre: 11, november: 11, novembro: 11, novembre: 11, nov: 11,
  diciembre: 12, december: 12, dezembro: 12, decembre: 12, dic: 12, dec: 12,
});
const MONTH_PATTERN = Object.keys(MONTH_NUMBERS).sort((a, b) => b.length - a.length).join("|");

function parseDateTokens(message, now = new Date(), afterDate = null) {
  // Recibe tanto dd/mm/aaaa como "20 de noviembre de 2026" (ES/EN/PT/FR).
  // Los rangos "del 20 al 22 de noviembre" comparten mes y año.
  const input = normalize(message);
  const parsed = [];
  const occupied = [];
  let invalid = false;
  const rangePattern = new RegExp(
    "\\b(?:del?\\s+|desde\\s+el?\\s+)?(\\d{1,2})\\s+(?:al?|hasta(?:\\s+el)?|to|au|ate)\\s+(\\d{1,2})\\s+(?:de\\s+|of\\s+|du\\s+|d['’]\\s*)?(" +
    MONTH_PATTERN + ")(?:\\s+(?:de\\s+)?(\\d{4}))?\\b", "g"
  );
  for (const match of input.matchAll(rangePattern)) {
    // A rejected range stays one rejected range. Never parse its departure
    // again as a standalone arrival after discarding an invalid first date.
    occupied.push([match.index, match.index + match[0].length]);
    const month = MONTH_NUMBERS[match[3]];
    const year = match[4] || "";
    const first = parseDateToken(match[1] + "/" + month + (year ? "/" + year : ""), now);
    const second = parseDateToken(match[2] + "/" + month + (year ? "/" + year : ""), now);
    if (!first?.value || !second?.value || second.value <= first.value) {
      invalid = true;
      continue;
    }
    parsed.push({ ...first, index: match.index });
    parsed.push({ ...second, index: match.index + 1 });
  }

  const monthPattern = new RegExp(
    "\\b(\\d{1,2})\\s+(?:de\\s+|of\\s+|du\\s+|d['’]\\s*)?(" +
    MONTH_PATTERN + ")(?:\\s+(?:de\\s+)?(\\d{4}))?\\b", "g"
  );
  const numericPattern = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\b/g;
  for (const [pattern, convert] of [
    [monthPattern, (match) => parseDateToken(match[1] + "/" + MONTH_NUMBERS[match[2]] + (match[3] ? "/" + match[3] : ""), now)],
    [numericPattern, (match) => parseDateToken(match[0], now)],
  ]) {
    for (const match of input.matchAll(pattern)) {
      if (occupied.some(([from, to]) => match.index >= from && match.index < to)) continue;
      const date = convert(match);
      if (date?.value) parsed.push({ ...date, index: match.index });
      else invalid = true;
    }
  }
  parsed.sort((a, b) => a.index - b.index);
  if (parsed.length >= 2 && parsed[1].value <= parsed[0].value && !parsed[1].explicitYear) {
    parsed[1].value = addIsoYear(parsed[1].value) || parsed[1].value;
  } else if (parsed.length === 1 && afterDate && parsed[0].value <= afterDate && !parsed[0].explicitYear) {
    parsed[0].value = addIsoYear(parsed[0].value) || parsed[0].value;
  }
  if (parsed.length >= 2 && parsed[1].value <= parsed[0].value) invalid = true;
  return { dates: invalid ? [] : parsed.slice(0, 2).map((item) => item.value), invalid };
}

function extractDateTokens(message, now = new Date(), afterDate = null) {
  return parseDateTokens(message, now, afterDate).dates;
}

function dateClarification(context, draft, language, reason) {
  const next = { ...draft, language, state: 'collecting', awaiting: 'dates', dates_need_confirmation: true };
  for (const key of ['pending_proposal', 'pricing_quote', 'quote_options', 'staff_confirmation', 'reservation_offer', 'guest_reservation_consent']) delete next[key];
  const messages = {
    es: reason === 'past' ? 'La fecha de ingreso ya pasó. ¿Qué fechas de entrada y salida deseas? 😊' : 'No puedo confirmar ese rango de fechas. ¿Me indicas las fechas completas de entrada y salida, incluido el año? 😊',
    en: reason === 'past' ? 'The check-in date has already passed. What check-in and check-out dates would you like? 😊' : 'Please confirm the complete check-in and check-out dates, including the year. 😊',
    pt: 'Confirme as datas completas de entrada e saída, incluindo o ano. 😊',
    fr: 'Veuillez confirmer les dates complètes d’arrivée et de départ, avec l’année. 😊',
  };
  return { handled: true, context: { ...context, whatsapp_mvp: next }, mode: 'global_reservation_collecting', reply: messages[language] || messages.es };
}

// Una fecha explícita de ingreso es un dato estructurado incluso cuando el
// modelo pregunta si ese día es la entrada. No inferir desde fechas aisladas,
// salidas ni hipótesis; nunca introducir fechas anteriores a hoy en Lima.
function explicitArrivalDate(message, now = new Date()) {
  const text = normalize(message);
  if (/\b(?:y si|que pasaria si|supongamos|hipotetic)\b/.test(text)) return null;
  if (!/\b(?:reservar|reserva|alojamiento|hospedaje|estadia)\b.{0,55}\b(?:para(?: el)? dia|para el|desde(?: el)?|a partir del|entrada el|ingreso el)\s+(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?|\d{4}-\d{2}-\d{2})\b/.test(text)) return null;
  const dates = extractDateTokens(message, now);
  return dates.length === 1 && dates[0] >= limaToday(now).iso ? dates[0] : null;
}

function normalizeStoredDate(value, now = new Date(), afterDate = null) {
  const raw = String(value || "").trim();
  if (!raw || /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return extractDateTokens(raw, now, afterDate)[0] || raw;
}

function namedCount(text, words) {
  const before = text.match(new RegExp("\\b(" + COUNT_TOKEN_PATTERN + ")\\s*(?:" + words + ")\\b"));
  const after = text.match(new RegExp("\\b(?:" + words + ")\\s*[:#-]?\\s*(" + COUNT_TOKEN_PATTERN + ")\\b"));
  const match = before || after;
  return match ? parseCountToken(match[1]) : null;
}

function additionalAdultRelativeCount(text) {
  return /\b(?:y|ademas|tambien)\s+(?:mi\s+)?(?:mama|madre|papa|padre|abuela|abuelo)\b/.test(text)
    ? 1
    : 0;
}

function coupleAdultCount(text) {
  const partner = "(?:pareja|espos[oa]|novi[oa])";
  const couple = new RegExp("\\b(?:yo\\s+y\\s+mi\\s+" + partner + "|mi\\s+" + partner + "\\s+y\\s+yo|somos\\s+(?:una\\s+)?pareja|(?:voy|viajo|ire|viajare|vamos|viajamos)\\s+con\\s+mi\\s+" + partner + ")\\b");
  if (!couple.test(text) || /\b(?:no somos|no vamos|no viajamos|sin mi pareja|sin mi espos[oa]|sin mi novi[oa])\b/.test(text)) return null;
  // Other groups or relatives need clarification rather than an undercount.
  if (/\b(?:otra pareja|mis padres|mis amigos|herman[oa]s?|amig[oa]s?|tios?|tias?)\b/.test(text)) return null;
  return 2;
}

function parseStandaloneCount(text) {
  const cleaned = normalize(text)
    .replace(/[.,!?¡¿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = cleaned.match(new RegExp(
    "^(?:(?:somos|son|seremos|vamos|para|en total|total de|we are|there are|for|nous sommes)\\s+)?(" +
    COUNT_TOKEN_PATTERN +
    ")(?:\\s+(?:personas?|huespedes?|guests?|people|adultos?|adults?))?$"
  ));
  return match ? parseCountToken(match[1]) : null;
}

function parseAgeList(text) {
  const cleaned = normalize(text)
    .replace(/\b(?:tienen|tiene|son|edad(?:es)?|anos?|years?|year|ages?|age|de|y|and|e|et)\b/g, " ")
    .replace(/[,:;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/^(?:\d{1,2}\s*)+$/.test(cleaned)) return null;
  const ages = cleaned.split(/\s+/).map(Number);
  if (!ages.length || ages.some((age) => !Number.isInteger(age) || age < 0 || age > 17)) return null;
  return ages;
}

function parseDescribedChildAges(text) {
  // In "1 tiene 4 y el otro 7", 1 identifies the child; it is not an age.
  const pattern = new RegExp("\\b(?:(?:uno|una|1)\\s+(?:tiene|de)|(?:el\\s+|la\\s+)?(?:otro|otra)(?:\\s+(?:tiene|de))?)\\s+(" + COUNT_TOKEN_PATTERN + ")\\b", "g");
  const ages = [...normalize(text).matchAll(pattern)].map((match) => parseCountToken(match[1]));
  return ages.length && ages.every((age) => age !== null && age >= 0 && age <= 17) ? ages : null;
}

function isNegativeAnswer(text) {
  const cleaned = normalize(text).replace(/[.,!?¡¿]/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:no|nope|ningun[oa]?|ninguna|ninguno|sem|nao|non|none|not any)$/.test(cleaned);
}

function mentionsNoCategory(text, words) {
  const value = normalize(text);
  const negative = "(?:sin|no|ni|tampoco|ningun[oa]?|without|sem|sans)";
  const verb = "(?:(?:hay|viajan|tenemos|llevamos|llevaremos|traemos|traeremos|viajamos\\s+con|vamos\\s+con|vamos\\s+a\\s+llevar|bring|have)\\s+)?";
  return new RegExp("\\b" + negative + "\\s+" + verb + "(?:" + words + ")\\b").test(value);
}

function collect(message, previous = {}, now = new Date(), understanding = null) {
  // Quotes saved before the invitation flag was introduced already showed it.
  if (previous.room_invitation_sent == null && previous.pricing_quote) previous={...previous,room_invitation_sent:true};
  if (understanding) {
    const next = applyBookingUnderstanding(previous, understanding.fields);
    const explicit = !["information", "hypothetical"].includes(understanding.intent)
      ? explicitArrivalDate(message, now) : null;
    if (explicit && !next.check_in && (!next.check_out || explicit < next.check_out)) next.check_in = explicit;
    if (next.check_in && (understanding.fields.check_in || explicit) || understanding.fields.check_out) delete next.dates_need_confirmation;
    if (next.room_preferences) next.preferences = roomPreferenceLabel(next.room_preferences);
    // Literal preferences remain available when the interpreter omits a clear
    // floor or the guest removes a preference. Informational turns never enter here.
    next.room_preferences = collectRoomPreferences(message, next.room_preferences);
    if (Object.keys(next.room_preferences).length || previous.room_preferences) next.preferences = roomPreferenceLabel(next.room_preferences);
    else delete next.room_preferences;
    return collectCommercialRequests(message, next);
  }
  const text = normalize(message);
  const next = { ...previous };
  // Normaliza también borradores guardados por versiones anteriores, que
  // podían conservar fechas como "10/12" sin año.
  if (next.check_in) next.check_in = normalizeStoredDate(next.check_in, now);
  if (next.check_out) next.check_out = normalizeStoredDate(next.check_out, now, next.check_in);

  if (previous.awaiting === "children") {
    if (isNegativeAnswer(text) || mentionsNoCategory(text, CHILD_WORDS)) next.children = 0;
    else {
      const count = namedCount(text, CHILD_WORDS) ?? parseStandaloneCount(text);
      if (count !== null) next.children = count;
    }
  }
  if (previous.awaiting === "pets") {
    if (isNegativeAnswer(text) || mentionsNoCategory(text, PET_WORDS)) next.pets = 0;
    else {
      const count = namedCount(text, PET_WORDS) ?? parseStandaloneCount(text);
      if (count !== null) next.pets = count;
    }
  }
  if (previous.awaiting === "guests") {
    const count = parseStandaloneCount(text);
    if (count !== null) next.total_guests = count;
  }
  if (previous.awaiting === "ages") {
    const ages = parseAgeList(text);
    if (ages) {
      const known = Array.isArray(previous.child_ages) ? previous.child_ages : [];
      next.child_ages = known.length > 0 && known.length < previous.children && ages.length <= previous.children - known.length
        ? [...known, ...ages] : ages;
    }
  }

  const dates = extractDateTokens(message, now, previous.check_in);
  if (dates.length) delete next.dates_need_confirmation;
  if (dates.length === 2) {
    next.check_in = dates[0];
    next.check_out = dates[1];
  } else if (dates.length === 1) {
    const mentionsArrival = /\b(?:ingresar|ingreso|ingresare|entrada|llegada|llegar|llego|check.in|arrive|arrival|arrivee|entrada)\b/.test(text);
    const mentionsDeparture = /\b(?:salir|salida|salgo|saldre|check.out|departure|depart|partir|sortie)\b/.test(text);
    if (mentionsArrival && !mentionsDeparture) next.check_in = dates[0];
    else if (mentionsDeparture && !mentionsArrival) next.check_out = dates[0];
    else if (!next.check_in) next.check_in = dates[0];
    else if (!next.check_out && dates[0] !== next.check_in) next.check_out = dates[0];
  }

  const adults = namedCount(text, ADULT_WORDS) ?? coupleAdultCount(text);
  const children = namedCount(text, CHILD_WORDS);
  const total = namedCount(text, TOTAL_WORDS) ??
    (previous.awaiting !== "ages" && /^(?:somos|seremos|we are|nous sommes)\s/.test(text) ? parseStandaloneCount(text) : null);
  const pets = namedCount(text, PET_WORDS);
  if (adults !== null) {
    next.adults = adults + additionalAdultRelativeCount(text);
  }
  if (children !== null) next.children = children;
  if (total !== null) {
    next.total_guests = total;
  }
  if (pets !== null) next.pets = pets;

  if (mentionsNoCategory(text, PET_WORDS)) next.pets = 0;
  if (mentionsNoCategory(text, CHILD_WORDS)) next.children = 0;
  if (/\b(?:no llevamos|no tenemos|no hay)\s+(?:mascotas?|perros?|gatos?|pets?|dogs?|cats?|cachorros?)\b/.test(text)) next.pets = 0;
  if (/\b(?:no hay|no viajan|no tenemos)\s+(?:nin[oa]s?|ninos?|children|kids?|criancas?|enfants?)\b/.test(text)) next.children = 0;

  const ageText = text.match(
    /\b(?:nin[oa]s?|ninos?|children|kids?|criancas?|enfants?)\s+(?:de|aged?|ages?)\s+((?:\d{1,2})(?:\s*(?:,|y|and|e|et)\s*\d{1,2})*)/
  )?.[1];
  if (ageText) {
    next.child_ages = (ageText.match(/\d{1,2}/g) || []).map(Number);
    if (next.children === undefined) next.children = next.child_ages.length;
  }
  if (Number(next.children) > 0) {
    const describedAges = parseDescribedChildAges(text);
    if (describedAges && describedAges.length === Number(next.children)) {
      next.child_ages = describedAges;
    }
  }

  if (next.children === 0) next.child_ages = [];
  if(/\b(?:no (?:va a |van a )?(?:compart(?:e|en|ira|iran|ir)|dorm(?:ira|iran))|cama (?:propia|separada|adicional) para (?:el |mi |los )?(?:bebe|nino)|separate bed for (?:the )?child|not share)\b/.test(text))next.young_children_share_bed=false;
  else if(/\b(?:comparte|comparten|compartira|compartiran|dormira|dormiran)\b.{0,55}\b(?:con nosotros|con sus padres|con los padres|nuestra cama)|\bshare (?:the |our )?bed\b/.test(text))next.young_children_share_bed=true;
  if ((next.adults == null || (total !== null && adults === null)) && next.total_guests != null && next.children != null) {
    const inferredAdults = next.total_guests - next.children;
    if (inferredAdults >= 0) next.adults = inferredAdults;
  }
  if (next.children != null && next.adults != null) {
    next.total_guests = next.adults + next.children;
  }

  const categories = [
    ["matrimonial-ejecutiva", /\bmatrimonial\s+ejecutiva\b/],
    ["matrimonial", /\bmatrimonial\s+estandar\b/],
    ["doble", /\b(?:doble|double)\b/],
    ["triple", /\b(?:triple|tripl[ea])\b/],
    ["familiar-2", /\bfamiliar\s*(?:2|dos)\b/],
    ["familiar", /\bfamiliar\s*(?:1|uno)\b/],
  ];
  for (const [slug, pattern] of categories) {
    if (pattern.test(text)) { next.category_slug = slug; break; }
  }
  const roomPreferences = collectRoomPreferences(message,
    previous.room_preferences || collectRoomPreferences(previous.preferences || ""));
  if (Object.keys(roomPreferences).length || previous.room_preferences || previous.preferences) {
    next.room_preferences = roomPreferences;
    next.preferences = roomPreferenceLabel(roomPreferences);
  }
  if (/\b(?:dos camas|2 camas|camas separadas|two beds|separate beds)\b/.test(text)) next.bed_preference = "separate";
  if (/\b(?:una cama|1 cama|cama matrimonial|one bed)\b/.test(text)) next.bed_preference = "matrimonial";
  const budget = text.match(/\b(?:presupuesto|maximo|hasta)\s*(?:s\/?\.?\s*)?(\d+(?:[.,]\d{1,2})?)\s*(?:soles?\s*)?por noche\b/);
  if (budget) next.max_nightly_budget = Number(budget[1].replace(",", "."));
  // Antes de aprobación humana, guardar solo la preferencia, no un pago confirmado.
  if (["handoff", "browsing", "collecting"].includes(previous?.state)) {
    const preference = paymentChoice(message);
    if (preference) next.preferred_payment_method = preference;
  }
  return collectCommercialRequests(message, next);
}

function containsStructuredBookingAnswer(message, state = {}, now = new Date()) {
  const text = normalize(message);
  return JSON.stringify(collectRoomPreferences(message,state.room_preferences || collectRoomPreferences(state.preferences))) !==
      JSON.stringify(state.room_preferences || collectRoomPreferences(state.preferences)) ||
    extractDateTokens(message, now, state?.check_in).length > 0 ||
    namedCount(text, ADULT_WORDS) !== null ||
    coupleAdultCount(text) !== null ||
    namedCount(text, CHILD_WORDS) !== null ||
    namedCount(text, TOTAL_WORDS) !== null ||
    namedCount(text, PET_WORDS) !== null ||
    parseStandaloneCount(text) !== null ||
    mentionsNoCategory(text, CHILD_WORDS) ||
    mentionsNoCategory(text, PET_WORDS) ||
    (["children", "pets"].includes(state?.awaiting) && isNegativeAnswer(text)) ||
    (state?.awaiting === "ages" && (parseAgeList(text) !== null || parseDescribedChildAges(text) !== null));
}

function changedBookingFields(previous, next) {
  const keys = [
    "check_in", "check_out", "adults", "children", "child_ages",
    "total_guests", "young_children_share_bed", "pets", "category_slug", "room_quantity", "preferences", "room_preferences", "bed_preference", "max_nightly_budget", "preferred_payment_method", "larger_category", "special_rate_requested", "group_distribution", "group_pricing_basis",
  ];
  return keys.filter((key) =>
    next[key] !== undefined &&
    JSON.stringify(previous?.[key]) !== JSON.stringify(next[key])
  );
}

function isGuestCountQuestion(text) {
  return /\b(?:cuantas|cuantos)\b/.test(text) &&
    /\b(?:personas|huespedes|serian|somos|total)\b/.test(text);
}

function formatGuestCountReply(data = {}) {
  const total = Number(data.total_guests ?? 0);
  const adults = Number(data.adults ?? total);
  const children = Number(data.children ?? 0);
  return "Según los datos que me compartiste, serían " + total +
    (total === 1 ? " huésped" : " huéspedes") + " en total: " +
    adults + (adults === 1 ? " adulto" : " adultos") + " y " +
    (children === 0 ? "ningún niño." : children + (children === 1 ? " niño." : " niños."));
}

function formatHandoffUpdateReply(data = {}, changed = []) {
  const parts = [];
  if (changed.some((key) => ["adults", "children", "total_guests"].includes(key))) {
    const total = Number(data.total_guests ?? 0);
    const adults = Number(data.adults ?? 0);
    const children = Number(data.children ?? 0);
    parts.push(total + (total === 1 ? " huésped" : " huéspedes") + " en total: " +
      adults + (adults === 1 ? " adulto" : " adultos") + " y " +
      (children === 0 ? "ningún niño" : children + (children === 1 ? " niño" : " niños")));
  }
  if (changed.includes("check_in") || changed.includes("check_out")) {
    parts.push("fechas " + formatSummaryDate(data.check_in) + " al " + formatSummaryDate(data.check_out));
  }
  if (changed.includes("pets")) {
    const pets = Number(data.pets ?? 0);
    parts.push(pets === 0 ? "sin mascotas" : pets + (pets === 1 ? " mascota" : " mascotas"));
  }
  if (changed.includes("child_ages")) {
    parts.push("edades de niños: " + (Array.isArray(data.child_ages) ? data.child_ages.join(", ") : "pendientes"));
  }
  if (changed.includes("category_slug")) {
    parts.push("categoría solicitada: " + (data.category_slug || "sin preferencia"));
  }
  if (changed.includes("preferences")) {
    parts.push("preferencias actualizadas");
  }
  if (changed.includes("preferred_payment_method")) {
    parts.push(data.preferred_payment_method === "pay_at_property"
      ? "preferencia de pago en el establecimiento (sujeta a aprobación)"
      : "preferencia de pago por Culqi (sujeta a aprobación)");
  }
  return "Gracias por la aclaración. Actualicé tu solicitud: " + parts.join("; ") +
    ". La disponibilidad y la confirmación final siguen pendientes del equipo.";
}

const labels = {
  es: {
    dates: "¡Perfecto! 😊 ¿Qué fechas de entrada y salida necesitas?",
    guests: "¿Cuántas personas vienen? Indícame los adultos y, si hay niños, sus edades. Por ejemplo: 2 adultos y un niño de 3 años.",
    children: "¿Viajan niños? Si es así, dime cuántos y sus edades.",
    ages: "¿Qué edades tienen los niños?",
    pets: "¿Llevarán mascotas? Si es así, ¿cuántas?",
    handoff: "¡Perfecto! 😊 Voy a comunicarte con una persona de nuestro equipo para confirmar disponibilidad y ayudarte a cerrar la reserva. Ya tiene los datos que compartiste; no necesitas repetirlos.",
    largeGroupHandoff: "¡Perfecto! 😊 Para grupos de 8 o más personas, nuestro equipo revisará la tarifa especial y la distribución de habitaciones. Ya tiene los datos que compartiste; no necesitas repetirlos.",
    multiRoomHandoff: "¡Perfecto! 😊 Por la cantidad de huéspedes, nuestro equipo debe revisar la distribución de varias habitaciones y confirmar la tarifa. Ya tiene los datos que compartiste.",
    customerName: "Para registrar la reserva, ¿me indicas tu nombre completo?",
    customerEmail: "Gracias. ¿Cuál es tu correo electrónico para enviarte los detalles de la reserva y el estado del pago?",
    customerEmailInvalid: "No pude reconocer ese correo. Escríbelo nuevamente, por ejemplo: nombre@correo.com.",
    customerPhone: "¿Me compartes un número de celular con código de país para asociarlo a la reserva?",
    customerPhoneInvalid: "No pude reconocer el número. Envíalo con código de país, por ejemplo +51987654321.",
    menu: MENU
  },
  en: {
    dates: "Perfect! 😊 What are your check-in and check-out dates?",
    guests: "How many people are coming? Please tell me the number of adults and children's ages, if any. For example: 2 adults and a 3-year-old child.",
    children: "Are there any children? If so, how many and what are their ages?",
    ages: "How old are the children?",
    pets: "Will you bring any pets? If so, how many?",
    handoff: "Perfect! 😊 I'll connect you with our team to check availability and complete the reservation. They will have the details you already shared.",
    largeGroupHandoff: "Perfect! 😊 For groups of 8 or more, our team will review the special rate and room allocation. They already have your details.",
    multiRoomHandoff: "Perfect! 😊 Your group needs more than one room. Our team will review the room allocation and confirm the rate; they already have your details.",
    customerName: "To register the reservation, may I have your full name?",
    customerEmail: "Thank you. What email address should receive your reservation and payment updates?",
    customerEmailInvalid: "I couldn't recognize that email. Please enter it again, for example: name@example.com.",
    customerPhone: "Please share a phone number with country code so we can attach it to the reservation.",
    customerPhoneInvalid: "I couldn't recognize that number. Please include the country code, for example +51987654321.",
    menu: "I can also help with: 1) Rooms and rates 2) Services 3) Location and directions 4) Policies and FAQs 5) Reservations."
  },
  pt: {
    dates: "Perfeito! 😊 Quais são as datas de entrada e saída?",
    guests: "Quantas pessoas vêm? Informe o número de adultos e as idades das crianças, se houver. Por exemplo: 2 adultos e uma criança de 3 anos.",
    children: "Há crianças na viagem? Se sim, quantas e quais são as idades?",
    ages: "Quais são as idades das crianças?",
    pets: "Vocês trarão animais de estimação? Quantos?",
    handoff: "Perfeito! 😊 Vou encaminhar você à nossa equipe para confirmar a disponibilidade e concluir a reserva. Não será necessário repetir os dados.",
    largeGroupHandoff: "Perfeito! 😊 Para grupos de 8 ou mais pessoas, nossa equipe avaliará a tarifa especial e a distribuição dos quartos.",
    multiRoomHandoff: "Perfeito! 😊 Seu grupo precisa de mais de um quarto. Nossa equipe avaliará a distribuição e confirmará a tarifa.",
    customerName: "Para registrar a reserva, qual é seu nome completo?",
    customerEmail: "Obrigado. Qual é seu e-mail para receber os detalhes da reserva e do pagamento?",
    customerEmailInvalid: "Não reconheci esse e-mail. Envie novamente, por exemplo: nome@exemplo.com.",
    customerPhone: "Informe um telefone com código do país para associarmos à reserva.",
    customerPhoneInvalid: "Não reconheci o telefone. Inclua o código do país, por exemplo +51987654321.",
    menu: "Posso ajudar com: 1) Quartos e tarifas 2) Serviços 3) Localização 4) Políticas e perguntas frequentes 5) Reserva."
  },
  fr: {
    dates: "Parfait ! 😊 Quelles sont vos dates d'arrivée et de départ ?",
    guests: "Combien de personnes voyagent ? Précisez le nombre d'adultes et l'âge des enfants, le cas échéant. Par exemple : 2 adultes et un enfant de 3 ans.",
    children: "Y a-t-il des enfants ? Si oui, combien et quel âge ont-ils ?",
    ages: "Quel âge ont les enfants ?",
    pets: "Voyagez-vous avec des animaux ? Si oui, combien ?",
    handoff: "Parfait ! 😊 Je vous mets en relation avec notre équipe pour vérifier les disponibilités et terminer la réservation. Vous n'aurez pas à répéter les informations.",
    largeGroupHandoff: "Parfait ! 😊 Pour les groupes de 8 personnes ou plus, notre équipe vérifiera le tarif spécial et la répartition des chambres.",
    multiRoomHandoff: "Parfait ! 😊 Votre groupe nécessite plusieurs chambres. Notre équipe vérifiera leur répartition et le tarif.",
    customerName: "Pour enregistrer la réservation, quel est votre nom complet ?",
    customerEmail: "Merci. Quelle adresse e-mail doit recevoir les détails de la réservation et du paiement ?",
    customerEmailInvalid: "Je n'ai pas reconnu cette adresse e-mail. Veuillez la saisir à nouveau.",
    customerPhone: "Veuillez indiquer un numéro de téléphone avec l'indicatif du pays.",
    customerPhoneInvalid: "Je n'ai pas reconnu ce numéro. Veuillez inclure l'indicatif du pays.",
    menu: "Je peux vous aider : 1) Chambres et tarifs 2) Services 3) Localisation 4) Règlement 5) Réservation."
  }
};

function missingQuestion(data, l) {
  const dictionary = labels[l] || labels.es;
  if (!data.dates_need_confirmation && data.check_in && !data.check_out) return ({es:'¿Qué fecha de salida necesitas? 😊',en:'What check-out date do you need? 😊',pt:'Qual é a data de saída? 😊',fr:'Quelle est votre date de départ ? 😊'})[l] || '¿Qué fecha de salida necesitas? 😊';
  if (!data.dates_need_confirmation && !data.check_in && data.check_out) return ({es:'¿Qué fecha de ingreso necesitas? 😊',en:'What check-in date do you need? 😊',pt:'Qual é a data de entrada? 😊',fr:'Quelle est votre date d’arrivée ? 😊'})[l] || '¿Qué fecha de ingreso necesitas? 😊';
  if (data.dates_need_confirmation || !data.check_in || !data.check_out) return dictionary.dates;
  if (data.adults == null) return dictionary.guests;
  if (data.children == null) return dictionary.children;
  if (data.children > 0 && (!Array.isArray(data.child_ages) || data.child_ages.length !== data.children)) return dictionary.ages;
  if (data.pets == null) return dictionary.pets;
  if (Number(data.total_guests) >= 8 && !data.group_distribution) return ({
    en:"How would you like to split the group between rooms? You can also say you have no preference.",
    pt:"Como preferem dividir o grupo entre os quartos? Também podem dizer que não têm preferência.",
    fr:"Comment souhaitez-vous répartir le groupe entre les chambres ? Vous pouvez aussi dire que vous n'avez pas de préférence.",
  })[l] || "¿Cómo prefieren distribuirse entre las habitaciones? También puedes indicar que no tienen preferencia.";
  return null;
}

function formatSummaryDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? match[3] + "/" + match[2] + "/" + match[1] : value;
}

export function formatGlobalHandoffSummary(data = {}) {
  const v = (value) => value === undefined || value === null || value === "" ? "Pendiente" : String(value);
  const ages = Array.isArray(data.child_ages) ? data.child_ages.join(", ") || "No aplica" : "Pendiente";
  const nights = data.check_in && data.check_out
    ? Math.max(0, Math.round((Date.parse(data.check_out + "T00:00:00Z") - Date.parse(data.check_in + "T00:00:00Z")) / 86400000))
    : null;
  const childPolicy = Array.isArray(data.child_ages)
    ? data.child_ages.map((age) => age <= 4 ? age + " años: sin cargo si usa cama disponible"
      : age <= 8 ? age + " años: S/ " + CHILD_NIGHTLY_SUPPLEMENT + " por niño y por noche dentro del cálculo"
      : age + " años: tarifa de adulto").join("; ") || "No aplica"
    : "Pendiente";
  const petCharge = Number(data.pets || 0) > 0 && nights
    ? "S/ " + (20 * Number(data.pets) * nights).toFixed(2) + " estimado (" + data.pets + " mascota(s) × S/ 20 × " + nights + " noche(s)); autorización previa"
    : Number(data.pets || 0) > 0 ? "S/ 20 por mascota/noche; autorización previa" : "No aplica";
  const recommendation = data.recommended_category
    ? data.recommended_category.name + " (capacidad " + data.recommended_category.capacity + ")"
    : "Pendiente de recomendación";
  return [
    "SOLICITUD DE RESERVA — VALIDACIÓN HUMANA",
    ...(data.pricing_quote ? [
      "Cotización calculada: S/ " + Number(data.pricing_quote.total_amount).toFixed(2),
      data.pricing_quote.min_nightly_amount != null && data.pricing_quote.min_nightly_amount !== data.pricing_quote.max_nightly_amount
        ? "Importes por noche (incluidos adicionales): S/ " + Number(data.pricing_quote.min_nightly_amount).toFixed(2) + "–S/ " + Number(data.pricing_quote.max_nightly_amount).toFixed(2)
        : "Alojamiento por noche: S/ " + Number(data.pricing_quote.nightly_amount).toFixed(2),
      "Niños de 5 a 8 años: S/ " + CHILD_NIGHTLY_SUPPLEMENT + " por niño y por noche dentro del cálculo; desde 9 años, tarifa de adulto.",
      "Niños pequeños compartiendo cama con sus padres: " + Number(data.pricing_quote.shared_children || 0),
      "Padres comparten cama de 1½ plazas: " + (data.pricing_quote.parents_share_one_half_bed ? "Sí" : "No requerido"),
    ] : []),
    "Ingreso: " + v(formatSummaryDate(data.check_in)),
    "Salida: " + v(formatSummaryDate(data.check_out)),
    "Noches: " + v(nights),
    "Adultos: " + v(data.adults),
    "Niños: " + v(data.children) + " · edades: " + ages,
    "Regla infantil: " + childPolicy,
    "Huéspedes totales: " + v(data.total_guests),
    "Mascotas: " + v(data.pets) + " · cargo de referencia: " + petCharge,
    "Categoría solicitada: " + v(data.category_slug),
    ...(data.room_quantity != null ? ["Cantidad de habitaciones solicitadas: " + v(data.room_quantity)] : []),
    "Categoría sugerida: " + recommendation,
    "Capacidad máxima de una habitación: " + v(data.max_single_room_capacity),
    "Preferencias: " + v(data.preferences),
    ...(data.larger_category ? ["Solicita categoría de mayor capacidad para tener más espacio; medidas físicas no confirmadas."] : []),
    ...(data.special_rate_requested ? ["Precio especial solicitado: pendiente de aprobación, sin descuento autorizado."] : []),
    ...(Number(data.total_guests) >= 8 ? ["Distribución solicitada: " + v(data.group_distribution), "Modalidad de cotización solicitada: " + ({per_person:"por persona",per_category:"por categoría"}[data.group_pricing_basis] || "a definir con el equipo")] : []),
    ...(data.pricing_quote?.internal_assignment ? ["Asignación interna sugerida: " + data.pricing_quote.internal_assignment.room_number, "Ventana pendiente de verificación: " + (data.pricing_quote.window_verification_required ? "sí" : "no")] : []),
    Number(data.total_guests || 0) >= 8
      ? "ATENCIÓN: grupo de 8 o más; tarifa especial y distribución de varias habitaciones a cargo del equipo."
      : "Estado: disponibilidad e importe pendientes de validación humana; todavía no existe reserva.",
  ].join("\n");
}


function recommendCategory(categories, state) {
  const party=guestComposition(state);
  if(!party || party.total>=8 || !Array.isArray(categories))return null;
  const item=categories.filter(c=>c?.slug && c.is_active!==false && categoryBedPlan(c,state).fits)
    .sort((a,b)=>Number(a.capacity)-Number(b.capacity)||Number(a.price_per_night)-Number(b.price_per_night))[0];
  return item ? {slug:item.slug,name:item.name,capacity:Number(item.capacity),price_per_night:Number(item.price_per_night)} : null;
}

function validPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

function validEmail(value) {
  const candidate = String(value || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(candidate) ? candidate : null;
}

function paymentChoice(text) {
  if (/[?¿]/.test(String(text || ""))) return null;
  const value = normalize(text).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:1|opcion 1|opcion uno|la primera|la primera opcion|primera opcion|prefiero la primera)$/.test(value) ||
      /(?:pagar|pago).*(?:establecimiento|hospedaje|al llegar|hotel|presencial|en persona|efectivo)|pay at (?:the )?hotel|pay at property|pay on arrival|no estabelecimento|pagar no hotel|payer sur place|sur place/.test(value)) {
    return "pay_at_property";
  }
  if (/^(?:2|opcion 2|opcion dos|la segunda|la segunda opcion|segunda opcion|prefiero la segunda)$/.test(value) ||
      /(?:pagar|pago).*(?:ahora|online|en linea|culqi)|pay now|pay online|pay with culqi|pagar agora|payer maintenant/.test(value)) {
    return "culqi_link";
  }
  return null;
}

function paymentReportedMessage(text) {
  return /\b(?:ya pague|he pagado|pago realizado|pague|ya realice el pago|ya hice el pago|paid|i have paid|payment sent|payment completed|ja paguei|paguei|j ai paye|j ai deja paye)\b/.test(normalize(text));
}

function asksBookingStatus(text) {
  return /\b(?:estado de mi reserva|como va mi reserva|mi reserva esta|esta confirmada|ya esta confirmada|confirmaron mi reserva|booking status|is my reservation|is it confirmed|reservation status|status da reserva|minha reserva|etat de ma reservation|ma reservation est)\b/.test(normalize(text));
}

function paymentOptionsReply(data, language = "es") {
  const amount = Number(data?.staff_confirmation?.total_amount || 0);
  const amountText = amount > 0 ? " Total confirmado: S/ " + amount.toFixed(2) + "." : "";
  const messages = {
    es: "¿Cómo prefieres realizar el pago?\\n1) Pagar en el establecimiento: registraremos tu reserva y pagarás al llegar.\\n2) Pagar ahora: te enviaremos un enlace seguro de Culqi." + amountText,
    en: "How would you like to pay?\\n1) Pay at the property: we will register your reservation and you will pay when you arrive.\\n2) Pay now: we will send you a secure Culqi payment link." + amountText,
    pt: "Como prefere pagar?\\n1) Pagar no estabelecimento: registraremos sua reserva e você pagará na chegada.\\n2) Pagar agora: enviaremos um link seguro da Culqi." + amountText,
    fr: "Comment souhaitez-vous payer ?\\n1) Payer sur place : nous enregistrerons votre réservation et vous paierez à votre arrivée.\\n2) Payer maintenant : nous vous enverrons un lien de paiement sécurisé Culqi." + amountText,
  };
  return messages[language] || messages.es;
}

function postApprovalReply(language, categoryName, amount) {
  const formatted = "S/ " + Number(amount).toFixed(2);
  const messages = {
    es: "¡Listo! Nuestro equipo verificó la disponibilidad de " + categoryName + " y confirmó el importe total de " + formatted + ". Para registrar tu reserva, ¿me indicas tu nombre completo?",
    en: "Great! Our team checked availability for " + categoryName + " and confirmed the total amount of " + formatted + ". To register your reservation, may I have your full name?",
    pt: "Perfeito! Nossa equipe verificou a disponibilidade de " + categoryName + " e confirmou o valor total de " + formatted + ". Para registrar sua reserva, qual é seu nome completo?",
    fr: "Parfait ! Notre équipe a vérifié la disponibilité de " + categoryName + " et confirmé le montant total de " + formatted + ". Pour enregistrer votre réservation, quel est votre nom complet ?",
  };
  return messages[language] || messages.es;
}

function paymentStatusReply(language, status) {
  const confirmed = status === "confirmed";
  const messages = {
    es: confirmed
      ? "¡Tu reserva está confirmada! El equipo verificó el pago. Gracias por elegir Casa Huéspedes Pimentel."
      : "Tu aviso de pago ya fue recibido. El equipo debe verificar el movimiento en Culqi; la reserva todavía no está confirmada. Te avisaremos cuando termine la revisión.",
    en: confirmed
      ? "Your reservation is confirmed. Our team verified the payment. Thank you for choosing Casa Huéspedes Pimentel."
      : "We received your payment notice. Our team must verify the transaction in Culqi; the reservation is not confirmed yet. We will notify you when the review is complete.",
    pt: confirmed
      ? "Sua reserva está confirmada. Nossa equipe verificou o pagamento. Obrigado por escolher a Casa Huéspedes Pimentel."
      : "Recebemos seu aviso de pagamento. Nossa equipe precisa verificar a transação na Culqi; a reserva ainda não está confirmada.",
    fr: confirmed
      ? "Votre réservation est confirmée. Notre équipe a vérifié le paiement. Merci d'avoir choisi Casa Huéspedes Pimentel."
      : "Nous avons reçu votre avis de paiement. Notre équipe doit vérifier la transaction dans Culqi ; la réservation n'est pas encore confirmée.",
  };
  return messages[language] || messages.es;
}

export function prepareGlobalReservation({ context = {}, category, totalAmount, externalUserId, channel, petAuthorized = false, childBedAvailabilityConfirmed = false, roomAssignment = null, windowPositionConfirmed = false }) {
  const current = context.whatsapp_mvp || {};
  const amount = Number(totalAmount);
  const categorySlug = String(category?.slug || "").trim().toLowerCase();
  const categoryName = String(category?.name || categorySlug).trim();
  if (current.state !== "handoff") {
    const error = new Error("La solicitud no está esperando validación humana.");
    error.statusCode = 409;
    throw error;
  }
  if (Number(current.total_guests || 0) >= 8) {
    const error = new Error("Los grupos de 8 o más huéspedes requieren gestión manual de varias habitaciones y tarifa especial.");
    error.statusCode = 409;
    throw error;
  }
  if (Number(current.max_single_room_capacity || 0) > 0 &&
      minimumRequiredBedPlaces(current) > Number(current.max_single_room_capacity)) {
    const error = new Error("La solicitud requiere varias habitaciones y debe gestionarse manualmente.");
    error.statusCode = 409;
    throw error;
  }
  if (!current.check_in || !current.check_out || !current.adults && !current.total_guests ||
      current.children == null || current.pets == null ||
      (Number(current.children) > 0 && (!Array.isArray(current.child_ages) || current.child_ages.length < Number(current.children)))) {
    const error = new Error("Faltan datos de la solicitud para confirmar disponibilidad.");
    error.statusCode = 409;
    throw error;
  }
  if (!categorySlug || !Number.isFinite(amount) || amount <= 0) {
    const error = new Error("Debes indicar una categoría y un importe total válidos.");
    error.statusCode = 400;
    throw error;
  }
  if (Number(current.pets || 0) > 0 && petAuthorized !== true) {
    const error = new Error("Las mascotas requieren autorización previa del hospedaje.");
    error.statusCode = 409;
    throw error;
  }
  const hasChildrenUsingAvailableBeds = Array.isArray(current.child_ages) &&
    current.child_ages.some((age) => Number(age) <= 4);
  if (hasChildrenUsingAvailableBeds && childBedAvailabilityConfirmed !== true) {
    const error = new Error("Debes confirmar que los niños de 0 a 4 años utilizarán camas disponibles.");
    error.statusCode = 409;
    throw error;
  }
  if (!categoryBedPlan(category,{...current,family_bed_arrangement_confirmed:true},{allowAssumedSharing:childBedAvailabilityConfirmed}).fits) {
    const error=new Error('La distribución de camas no admite al grupo con las condiciones indicadas.');
    error.statusCode=409;throw error;
  }
  const language = current.language || "es";
  const next = {
    ...current,
    category_slug: categorySlug,
    recommended_category: {
      slug: categorySlug,
      name: categoryName,
      capacity: Number(category.capacity),
      price_per_night: Number(category.price_per_night || 0),
    },
    customer_phone: current.customer_phone || (channel === "whatsapp" ? validPhone(externalUserId) : ""),
    staff_confirmation: {
      confirmed: true,
      child_policy_version: CHILD_POLICY_VERSION,
      family_bed_arrangement_confirmed: true,
      category_slug: categorySlug,
      category_name: categoryName,
      total_amount: amount,
      pet_authorized: Number(current.pets || 0) > 0 ? true : null,
      child_bed_availability_confirmed: hasChildrenUsingAvailableBeds ? true : null,
      room_assignment: roomAssignment,
      window_position_confirmed: windowPositionConfirmed,
      confirmed_at: new Date().toISOString(),
    },
    state: "awaiting_customer_name",
    awaiting: "customer_name",
  };
  return {
    context: { ...context, state: "whatsapp_mvp", whatsapp_mvp: next },
    reply: postApprovalReply(language, categoryName, amount),
  };
}

export function handleGlobalReservationTurn(input) {
  const pause=handleConversationPause(input);
  if(pause)return pause;
  const summary=staySummaryFields(input.message);
  if(summary)return {handled:true,context:input.context||{},mode:'global_reservation_summary',
    reply:formatStaySummary(input.context?.whatsapp_mvp,summary,input.context?.whatsapp_mvp?.language||'es')};
  const distribution=groupDistributionUnderstanding(input.message,input.context?.whatsapp_mvp);
  if(distribution)input={...input,understanding:distribution};
  const dialogue=input.quoteDialogue || handleQuoteDialogue(input);
  if(dialogue) return validateProgressDates(dialogue,input,dialogue.context?.whatsapp_mvp?.language || 'es');
  let understood = input.understanding;
  const prior = input.context?.whatsapp_mvp;
  // Interpret an age answer in the step that asked for ages. Possible values
  // stay separate from confirmed ages until the guest accepts or corrects them.
  if (prior?.awaiting === "ages" && prior.children > 0) {
    const pending = prior.pending_child_ages;
    const answer = normalize(input.message).replace(/[¿?¡!.,]/g,"").trim();
    const yes = /^(?:si|si te confirmo|si confirmo|si correcto|si asi es|correcto|exacto|asi es|confirmo)$/.test(answer) ||
      (understood?.intent === "continue" && !understood.clarification && !Object.keys(understood.fields || {}).length);
    const no = /^(?:no|no es correcto|incorrecto)$/.test(answer);
    const parsed = childAgeAnswer(input.message, prior.children);
    if (pending && (yes || no || parsed)) {
      const draft = {...prior};
      delete draft.pending_child_ages;
      input = {...input,context:{...input.context,whatsapp_mvp:draft}};
      if (yes) {
        understood = {intent:"details",fields:{child_ages:pending}};
      } else if (no) {
        return {handled:true,context:input.context,mode:"global_reservation_clarification",
          reply:"¿Qué edad tiene cada niño? 😊"};
      }
    }
    if (parsed) {
      const known = Array.isArray(prior.child_ages) ? prior.child_ages : [];
      if (!/\b(?:uno|una)\b/.test(normalize(input.message)) && known.length > 0 && known.length < prior.children && parsed.ages.length <= prior.children-known.length) {
        parsed.ages = [...known,...parsed.ages];
      }
      if (parsed.ages.length !== prior.children) {
        return {handled:true,context:input.context,mode:"global_reservation_clarification",
          reply:"¿Me confirmas qué edades tienen los "+prior.children+" niños? 😊"};
      }
      if (parsed.uncertain) {
        return {handled:true,context:{...input.context,whatsapp_mvp:{...input.context.whatsapp_mvp,pending_child_ages:parsed.ages}},
          mode:"global_reservation_clarification",
          reply:"¿Me confirmas que las edades son "+parsed.ages.join(" y ")+" años? 😊"};
      }
      understood = {intent:"details",fields:{child_ages:parsed.ages}};
    }
    if (understood !== input.understanding) input = {...input,understanding:understood};
  }
  if (understood?.intent === "information") return { handled: false, context: input.context || {} };
  const originalContext = input.context || {};
  const context = understood?.intent === "new_request" ? {} : reservationContextForMessage(input.message, originalContext);
  const previous = context.whatsapp_mvp || {};
  const language = understood?.language || detectLanguage(input.message, previous.language || originalContext.whatsapp_mvp?.language || "es");
  const clarification = understood?.clarification || (language === "en"
    ? "Which detail would you like to change or clarify?"
    : "¿Qué dato deseas cambiar o aclarar?");
  if (understood?.intent === "hypothetical") {
    return { handled: true, context: originalContext, mode: "global_reservation_clarification",
      reply: understood.clarification || (language === "en"
        ? "Would you like to change your request or just explore another option?"
        : "¿Quieres cambiar la solicitud actual o solo consultar otra opción?") };
  }

  // Validate the literal range even when a model proposes plausible dates.
  // Informational/hypothetical messages have already returned without mutation.
  if ((previous.state || reservationIntent(normalize(input.message)) || understood?.fields?.check_in || understood?.fields?.check_out) &&
      parseDateTokens(input.message, input.now, previous.check_in).invalid) {
    const fields = { ...(understood?.fields || {}) };
    delete fields.check_in; delete fields.check_out;
    const draft = collect(input.message, previous, input.now, { intent: 'details', fields });
    return dateClarification(context, draft, language, 'invalid');
  }

  const pending = previous.pending_proposal;
  const answer = normalize(input.message).replace(/[.!¡¿?,]/g, "").trim();
  const acceptsProposal = /^(?:si|si por favor|si correcto|correcto|exacto|asi es|yes|yes please|yes thats right|that's right|correct|ok|vale|confirmo|confirmed|confirm)$/.test(answer);
  const rejectsProposal = /^(?:no|no gracias|no thanks|nope)$/.test(answer);
  if (pending && (acceptsProposal || rejectsProposal)) {
    const answerLanguage = /^(?:yes|yes please|yes thats right|that's right|correct|confirmed|confirm|no thanks|nope)$/.test(answer) ? "en"
      : /^(?:si|si por favor|si correcto|correcto|exacto|asi es|confirmo|vale)$/.test(answer) ? "es" : language;
    const draft = { ...previous, language: answerLanguage };
    delete draft.pending_proposal;
    if (rejectsProposal) {
      draft.awaiting = "dates";
      draft.dates_need_confirmation = true;
      return { handled: true, context: { ...context, whatsapp_mvp: draft }, mode: "global_reservation_collecting",
        reply: labels[draft.language]?.dates || labels.es.dates };
    }
    // Persisted proposals are validated again before becoming confirmed dates.
    const from = pending.check_in, to = pending.check_out;
    const validIso = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(value + "T00:00:00Z")) && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
    if (!validIso(from) || !validIso(to) || to <= from || from < limaToday(input.now || new Date()).iso) {
      draft.awaiting = "dates";
      draft.dates_need_confirmation = true;
      return { handled: true, context: { ...context, whatsapp_mvp: draft }, mode: "global_reservation_collecting", reply: labels[draft.language]?.dates || labels.es.dates };
    }
    understood = { intent: "details", fields: { check_in: from, check_out: to }, language: draft.language };
    input = { ...input, context: { ...context, whatsapp_mvp: draft }, understanding: understood };
  } else if (understood?.proposal || (pending && !understood?.fields?.check_in && !understood?.fields?.check_out)) {
    const draft = applyBookingUnderstanding(previous, understood?.fields || {});
    draft.pending_proposal = understood?.proposal || pending;
    draft.state = "collecting";
    draft.language = language;
    draft.intent_id ||= randomUUID();
    draft.reservation_requested = previous.reservation_requested || reservationIntent(normalize(input.message));
    draft.awaiting = "proposal_confirmation";
    delete draft.pricing_quote;
    delete draft.quote_options;
    delete draft.staff_confirmation;
    const p = draft.pending_proposal;
    const nights = Math.round((Date.parse(p.check_out + "T00:00:00Z") - Date.parse(p.check_in + "T00:00:00Z")) / 86400000);
    const date = value => new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, {
      day: "numeric", month: "long", year: "numeric", timeZone: "America/Lima",
    }).format(new Date(value + "T12:00:00Z"));
    const reply = language === "en"
      ? `Would you stay ${nights} ${nights === 1 ? "night" : "nights"}, arriving on ${date(p.check_in)} and leaving on ${date(p.check_out)}?`
      : language === "pt"
        ? `Seriam ${nights} noite(s), de ${date(p.check_in)} até ${date(p.check_out)}?`
        : language === "fr"
          ? `Confirmez-vous ${nights} nuit(s), du ${date(p.check_in)} au ${date(p.check_out)} ?`
          : `¿Te quedarías ${nights} ${nights === 1 ? "noche" : "noches"}, con entrada el ${date(p.check_in)} y salida el ${date(p.check_out)}?`;
    return { handled: true, context: { ...context, state: "whatsapp_mvp", whatsapp_mvp: draft },
      mode: "global_reservation_clarification", reply: understood?.clarification ? clarification + " " + reply : reply };
  } else if (pending) {
    const draft = { ...previous };
    delete draft.pending_proposal;
    input = { ...input, context: { ...context, whatsapp_mvp: draft } };
  }

  // Recupera el día de entrada si el intérprete lo marcó como ambiguo
  // pese a una formulación inequívoca de reserva.
  if (understood?.intent === "unclear" && !understood.proposal && !previous.check_in &&
      !understood.fields?.check_in && (!understood.clarification_field || understood.clarification_field === "dates")) {
    const checkIn = explicitArrivalDate(input.message, input.now);
    if (checkIn && (!previous.check_out || checkIn < previous.check_out)) {
      understood = { ...understood, intent: "details", fields: { ...(understood.fields || {}), check_in: checkIn },
        clarification: null, clarification_field: null };
      input = { ...input, understanding: understood };
    }
  }

  if (understood?.intent === "unclear") {
    let nextContext = context;
    if (Object.keys(understood.fields || {}).length || understood.clarification_field || (!previous.state && reservationIntent(normalize(input.message)))) {
      const draft = applyBookingUnderstanding(previous, understood.fields || {});
      Object.assign(draft, { state: "collecting", language, intent_id: previous.intent_id || randomUUID(),
        awaiting: understood.clarification_field || (draft.children > 0 && !draft.child_ages ? "ages" : "clarification") });
      delete draft.pricing_quote;
      delete draft.quote_options;
      delete draft.staff_confirmation;
      nextContext = { ...context, state: "whatsapp_mvp", whatsapp_mvp: draft };
    }
    return { handled: true, context: nextContext, mode: "global_reservation_clarification",
      reply: clarification };
  }
  // Keep collecting questions short and conversational. Room links belong in
  // the actual offer/quote, not after every date, age or pet clarification.
  return validateProgressDates(handleReservationTurn(input),input,language);
}

function validateProgressDates(result,input,language) {
  const draft = result.context?.whatsapp_mvp;
  // Existing recorded bookings remain queryable. New offers and actions must
  // never proceed with a past arrival or an invalid/overlong stay.
  if (result.handled && draft && !draft.booking?.id && !/^(?:booking_created|booked)/.test(draft.state || '')) {
    const today = limaToday(input.now).iso;
    const nights = (Date.parse(draft.check_out) - Date.parse(draft.check_in)) / 86400000;
    if (draft.check_in && draft.check_in < today) return dateClarification(result.context, draft, language, 'past');
    if (draft.check_in && draft.check_out && (!Number.isInteger(nights) || nights < 1 || nights > 60)) {
      return dateClarification(result.context, draft, language, 'invalid');
    }
  }
  return result;
}

function handleReservationTurn({
  message,
  context = {},
  now = new Date(),
  externalUserId = "",
  channel,
  categories = [],
  pricingIntent = false,
  understanding = null,
}) {
  const text = normalize(message);
  const previousLanguage = context.whatsapp_mvp?.language || "es";
  context = understanding?.intent === "new_request" ? {} : reservationContextForMessage(message, context);
  const state = context.whatsapp_mvp || null;
  const language = understanding?.language || detectLanguage(message, state?.language || previousLanguage);
  const dictionary = labels[language] || labels.es;
  const interpretedPlanning = ["details", "correction"].includes(understanding?.intent) &&
    ["check_in", "check_out", "adults", "children", "total_guests", "category_slug", "room_quantity"].some(key => understanding.fields?.[key] !== undefined);
  const intent = reservationIntent(text) || isRoomRecommendationInquiry(message) || pricingIntent || understanding?.intent === "new_request" || interpretedPlanning || collectCommercialRequests(message).larger_category || collectCommercialRequests(message).special_rate_requested;
  if (isAssistantMenuRequest(message)) {
    return { handled: true, reply: dictionary.menu, mode: "global_reservation_menu", context };
  }

  if (state?.state === "quoted") {
    const updated = collect(message, state, now, understanding);
    const optionNumber=String(message).trim().match(/^(?:opci[oó]n\s*)?([1-3])[.! ]*$/i)?.[1];
    const choice = chosenQuotedOption(message, state.quote_options);
    if (choice) updated.category_slug = choice.category_slug;
    updated.language = language;
    const changed = changedBookingFields(state, updated);
    const cheaper = isCheaperRequest(message);
    const selectedNow = Boolean(state.category_selection_pending && choice);
    if (changed.length || cheaper || optionNumber || selectedNow) {
      if (selectedNow) updated.category_selection_pending = false;
      delete updated.staff_confirmation;
      delete updated.reservation_offer;
      delete updated.guest_reservation_consent;
      if (changed.length) {
        delete updated.pricing_quote;
        delete updated.quote_options;
      }
      if (cheaper) updated.price_preference = "lower";
      const question = missingQuestion(updated, language);
      if (question) {
        updated.state = "collecting";
        updated.awaiting = updated.dates_need_confirmation || !updated.check_in || !updated.check_out ? "dates"
          : updated.adults == null ? "guests" : updated.children == null ? "children"
          : updated.children > 0 && (!updated.child_ages || updated.child_ages.length !== updated.children) ? "ages" : updated.pets == null ? "pets" : "group_distribution";
        return { handled: true, context: { ...context, whatsapp_mvp: updated }, reply: question, mode: "global_reservation_collecting" };
      }
      if (Number(updated.total_guests) >= 8 || updated.special_rate_requested) {
        updated.state="collecting";
        return handleReservationTurn({message,context:{...context,whatsapp_mvp:updated},now,externalUserId,channel,categories,pricingIntent:true,understanding});
      }
      return { handled: true, action: "calculate_quote", cheaper,
        explicitCategory: Boolean(choice) || changed.includes("category_slug"),
        context: { ...context, whatsapp_mvp: updated }, mode: "occupancy_quote" };
    }
    if (/^(?:no(?: gracias)?|no quiero(?: reservar)?|solo (?:estoy )?consultando|not now|no thanks)[.! ]*$/.test(text)) {
      const next={...state,state:"browsing"};
      delete next.reservation_offer; delete next.guest_reservation_consent;
      return {handled:true,context:{...context,whatsapp_mvp:next},reply:"Claro 😊. Puedes seguir consultándome lo que necesites.",mode:"reservation_offer_declined"};
    }
    if (state.category_selection_pending && (acceptsQuote(message) ||
        /^(?:si|si por favor|ok|okay|dale|perfecto|de acuerdo|me gusta|esa|gracias|confirmo)[.! ]*$/.test(text))) {
      return { handled: true, context, mode: "room_category_choice",
        reply: "¿Cuál de las categorías presentadas prefieres? Indícame su nombre o número de opción. 😊" };
    }
    if (acceptsQuote(message) && state.reservation_offer?.version===1) return {
      handled:true,action:state.reservation_offer.requires_quote ? "accept_quote" : "request_staff_review",
      context,mode:"reservation_interest_confirmed"
    };
    if (acceptsQuote(message) || /^(?:si|si por favor|ok|okay|dale|perfecto|de acuerdo|me gusta|esa|gracias|confirmo)[.! ]*$/.test(text)) {
      return {handled:true,context:{...context,whatsapp_mvp:{...state,reservation_offer:{version:1,requires_quote:Boolean(state.pricing_quote)}}},
        reply:reservationOfferQuestion(language,Number(state.room_quantity)>1 || Number(state.total_guests)>Number(state.max_single_room_capacity || 5)),
        mode:"reservation_offer"};
    }
    if (pricingIntent || intent) return { handled: true, action: "calculate_quote", context, mode: "occupancy_quote" };
    return { handled: false, context };
  }

  if (state?.state === "handoff") {
    const updated = collect(message, state, now, understanding);
    updated.language = language;
    updated.state = "handoff";
    delete updated.awaiting;
    const maxCapacity = Array.isArray(categories) && categories.length
      ? Math.max(...categories.map((item) => Number(item.capacity || 0)))
      : Number(updated.max_single_room_capacity || 0);
    if (maxCapacity > 0) updated.max_single_room_capacity = maxCapacity;
    const suggested = recommendCategory(categories, updated);
    if (Number(updated.total_guests || 0) < 8 && suggested) {
      const selected = categories.find((item) => item.slug === updated.category_slug);
      updated.recommended_category = selected && categoryBedPlan(selected,updated).fits
        ? {
            slug: String(selected.slug),
            name: String(selected.name || selected.slug),
            capacity: Number(selected.capacity),
            price_per_night: Number(selected.price_per_night || 0),
          }
        : suggested;
    } else if (Number(updated.total_guests || 0) >= 8) {
      updated.recommended_category = null;
    }
    const changed = changedBookingFields(state, updated);
    if (changed.length > 0) {
      delete updated.pricing_quote;
      delete updated.staff_confirmation;
      return {
        handled: true,
        context: { ...context, whatsapp_mvp: updated, state: "whatsapp_mvp" },
        reply: formatHandoffUpdateReply(updated, changed),
        mode: "global_reservation_handoff_update",
      };
    }
    if (isGuestCountQuestion(text) && state.total_guests != null) {
      return {
        handled: true,
        context,
        reply: formatGuestCountReply(state),
        mode: "global_reservation_summary",
      };
    }
    return { handled: false, context };
  }

  if (["awaiting_customer_name", "awaiting_customer_email", "awaiting_customer_phone", "awaiting_payment_choice"].includes(state?.state)) {
    if (/[¿?]/.test(String(message || "")) &&
        !containsStructuredBookingAnswer(message, state, now)) {
      return { handled: false, context };
    }
    const updatedBooking = collect(message, state, now);
    const changed = changedBookingFields(state, updatedBooking)
      .filter((key) => key !== "preferred_payment_method");
    if (changed.length > 0) {
      const reset = { ...updatedBooking, state: "handoff" };
      delete reset.awaiting;
      delete reset.staff_confirmation;
      delete reset.pricing_quote;
      return {
        handled: true,
        context: { ...context, state: "whatsapp_mvp", whatsapp_mvp: reset },
        reply: formatHandoffUpdateReply(reset, changed) + " El equipo debe validar nuevamente la disponibilidad y el importe.",
        mode: "human_review_required",
      };
    }

    const next = { ...state, language };
    if (state.state === "awaiting_customer_name") {
      const name = String(message || "").trim().replace(/\s+/g, " ");
      if (name.length < 3 || name.length > 120 || /@/.test(name) || /^\d+$/.test(name)) {
        return { handled: true, context, reply: labels[language]?.customerName || labels.es.customerName, mode: "global_reservation_collecting" };
      }
      next.customer_name = name;
      const phone = (channel === "whatsapp" ? validPhone(externalUserId) : "") || validPhone(next.customer_phone);
      if (phone) {
        next.customer_phone = phone;
        next.state = "awaiting_customer_email";
        next.awaiting = "customer_email";
        return { handled: true, context: { ...context, state: "whatsapp_mvp", whatsapp_mvp: next }, reply: labels[language]?.customerEmail || labels.es.customerEmail, mode: "global_reservation_collecting" };
      }
      next.state = "awaiting_customer_phone";
      next.awaiting = "customer_phone";
      return { handled: true, context: { ...context, state: "whatsapp_mvp", whatsapp_mvp: next }, reply: labels[language]?.customerPhone || labels.es.customerPhone, mode: "global_reservation_collecting" };
    }

    if (state.state === "awaiting_customer_email") {
      const email = validEmail(message);
      if (!email) {
        return { handled: true, context, reply: labels[language]?.customerEmailInvalid || labels.es.customerEmailInvalid, mode: "global_reservation_collecting" };
      }
      next.customer_email = email;
      next.state = "awaiting_payment_choice";
      next.awaiting = "payment_choice";
      return { handled: true, context: { ...context, state: "whatsapp_mvp", whatsapp_mvp: next }, reply: paymentOptionsReply(next, language), mode: "global_reservation_payment_choice" };
    }

    if (state.state === "awaiting_customer_phone") {
      const phone = validPhone(message);
      if (!phone) {
        return { handled: true, context, reply: labels[language]?.customerPhoneInvalid || labels.es.customerPhoneInvalid, mode: "global_reservation_collecting" };
      }
      next.customer_phone = phone;
      next.state = "awaiting_customer_email";
      next.awaiting = "customer_email";
      return { handled: true, context: { ...context, state: "whatsapp_mvp", whatsapp_mvp: next }, reply: labels[language]?.customerEmail || labels.es.customerEmail, mode: "global_reservation_collecting" };
    }

    const selectedMethod = paymentChoice(text);
    if (!selectedMethod) {
      return { handled: true, context, reply: paymentOptionsReply(state, language), mode: "global_reservation_payment_choice" };
    }
    const selectedContext = {
      ...context,
      state: "whatsapp_mvp",
      whatsapp_mvp: {
        ...state,
        language,
        payment_method: selectedMethod,
        state: "creating_booking",
      },
    };
    return {
      handled: true,
      action: "create_booking",
      paymentMethod: selectedMethod,
      context: selectedContext,
      mode: "global_reservation_create_booking",
    };
  }

  if (["booked", "payment_reported", "confirmed"].includes(state?.state)) {
    if (state.payment_method === "culqi_link" && paymentReportedMessage(text)) {
      if (state.state === "payment_reported") {
        return {
          handled: true,
          context,
          reply: paymentStatusReply(language, "payment_reported"),
          mode: "global_reservation_payment_reported",
        };
      }
      return { handled: true, action: "report_payment", context, mode: "global_reservation_report_payment" };
    }
    if (state.payment_method === "pay_at_property" && paymentReportedMessage(text)) {
      return {
        handled: true,
        context,
        reply: "Tu reserva ya está registrada y el pago quedó pendiente para realizarse directamente en el establecimiento.",
        mode: "global_reservation_booking_created",
      };
    }
    if (asksBookingStatus(text)) {
      return { handled: true, action: "refresh_booking_status", context, mode: "global_reservation_booking_status" };
    }
  }

  if (!state && !intent) {
    const preliminary = collect(message, {}, now, understanding);
    const hasDetails = ["check_in", "total_guests", "adults", "children", "pets", "category_slug", "preferences"]
      .some((key) => preliminary[key] !== undefined);
    if (!hasDetails) return { handled: false, context };
    return {
      handled: false,
      context: {
        ...context,
        whatsapp_mvp: { ...preliminary, language, state: "browsing" },
      },
    };
  }
  if (state?.state === "browsing" && !intent) {
    return {
      handled: false,
      context: {
        ...context,
        whatsapp_mvp: { ...collect(message, state, now, understanding), language, state: "browsing" },
      },
    };
  }
  if (state?.state === "collecting" && !intent && !understanding && /[¿?]/.test(String(message)) &&
      !containsStructuredBookingAnswer(message, state, now)) {
    return { handled: false, context };
  }

  const data = collect(message, state || {}, now, understanding);
  data.language = language;
  data.reservation_requested = state?.reservation_requested || reservationIntent(text);
  data.state = "collecting";
  delete data.conversation_paused;
  data.intent_id = state?.intent_id || randomUUID();
  delete data.awaiting;

  const maxCapacity = Array.isArray(categories) && categories.length
    ? Math.max(...categories.map((item) => Number(item.capacity || 0)))
    : Number(data.max_single_room_capacity || 0);
  if (maxCapacity > 0) data.max_single_room_capacity = maxCapacity;
  const suggested = recommendCategory(categories, data);
  if (data.total_guests != null && Number(data.total_guests) < 8 && suggested) {
    const selected = categories.find((item) => item.slug === data.category_slug);
    data.recommended_category = selected && categoryBedPlan(selected,data).fits
      ? {
          slug: String(selected.slug),
          name: String(selected.name || selected.slug),
          capacity: Number(selected.capacity),
          price_per_night: Number(selected.price_per_night || 0),
        }
      : suggested;
  } else if (Number(data.total_guests || 0) >= 8) {
    data.recommended_category = null;
  }

  const nextContext = { ...context, whatsapp_mvp: data, state: "whatsapp_mvp" };
  const question = missingQuestion(data, language);
  if (question) {
    data.awaiting = data.dates_need_confirmation || !data.check_in || !data.check_out ? "dates"
      : data.adults == null ? "guests"
      : data.children == null ? "children"
      : data.children > 0 && (!Array.isArray(data.child_ages) || data.child_ages.length !== data.children) ? "ages"
      : data.pets == null ? "pets" : "group_distribution";
    return { handled: true, context: nextContext, reply: question, mode: "global_reservation_collecting" };
  }

  if (Number(data.total_guests) >= 8 || data.special_rate_requested) {
    data.state = "quoted";
    data.category_selection_pending = false;
    data.reservation_offer = {version:1,requires_quote:false};
    delete data.pending_quote_choice;
    delete data.pricing_quote; delete data.quote_options; delete data.staff_confirmation;
    delete data.guest_reservation_consent;
    return {handled:true,context:nextContext,mode:"commercial_review_offer",
      reply:commercialReviewOffer(data,language)+"\n\n"+reservationOfferQuestion(language,Number(data.total_guests)>=8)};
  }

  if (Number(data.room_quantity) > 1) return {
    handled: true, action: "calculate_quote", explicitCategory: true,
    context: nextContext, mode: "occupancy_quote",
  };

  if (hasOccupancyRates(categories) && Number(data.total_guests) < 8 &&
      minimumRequiredBedPlaces(data) <= Number(data.max_single_room_capacity)) {
    return {
      handled: true, action: "calculate_quote", explicitCategory: Boolean(data.category_slug),
      context: nextContext, mode: "occupancy_quote",
    };
  }

  data.state = "quoted";
  data.reservation_offer={version:1,requires_quote:false};
  delete data.guest_reservation_consent;
  const multiple=Number(data.total_guests || 0)>=8 ||
    minimumRequiredBedPlaces(data)>Number(data.max_single_room_capacity || 5);
  const categoryName=data.recommended_category?.name;
  const recommendation=({
    es:multiple ? "Por el tamaño de tu grupo, te recomendamos varias habitaciones." : categoryName ? "Te recomendamos la categoría "+categoryName+"." : "Nuestro equipo puede orientarte sobre una habitación adecuada para tu grupo.",
    en:multiple ? "For your group, we recommend several rooms." : categoryName ? "We recommend "+categoryName+"." : "Our team can help you find a suitable room for your group.",
    pt:multiple ? "Para seu grupo, recomendamos vários quartos." : categoryName ? "Recomendamos "+categoryName+"." : "Nossa equipe pode orientar sobre um quarto adequado para seu grupo.",
    fr:multiple ? "Pour votre groupe, nous recommandons plusieurs chambres." : categoryName ? "Nous recommandons "+categoryName+"." : "Notre équipe peut vous aider à choisir une chambre adaptée à votre groupe.",
  })[language];
  const recommendationReply=data.room_invitation_sent ? recommendation : appendRoomInvitation(recommendation,language);
  data.room_invitation_sent=true;
  return {handled:true,context:nextContext,
    reply:recommendationReply+"\n\n"+reservationOfferQuestion(language,multiple),
    mode:"reservation_offer"};
}
