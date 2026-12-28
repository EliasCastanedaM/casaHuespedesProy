// A group-rate threshold does not authorize an automatic handoff.
export function approvedLimits(rules) {
  const rule = rules?.grupos_8;
  const config = rule?.review_status === "verified" && rule.active !== false ? rule.config : {};
  const positive = n => Number.isSafeInteger(n) && n > 0 ? n : null;
  return {maxGuests:positive(config?.max_regular_guests), maxNights:positive(config?.max_regular_nights)};
}

export function exceedsLimit(stay, {maxGuests,maxNights}) {
  if (!stay) return false;
  const guests = (stay.adults || 0) + (stay.ages?.length || 0);
  const validDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().slice(0,10) === x;
  const nights = validDate(stay.arrival) && validDate(stay.departure)
    ? (Date.parse(stay.departure)-Date.parse(stay.arrival))/86400000 : stay.nights;
  return Boolean((maxGuests > 0 && guests > maxGuests) || (maxNights > 0 && nights > maxNights));
}

// Handle simple requests before the reservation menu or pricing shortcuts.
// Ambiguous requests go through structured stay extraction.
export function explicitExcess(message, limits) {
  if (!limits.maxGuests && !limits.maxNights) return false;
  const words = ["cero","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce"];
  const text = String(message).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/\b(uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b/g,w=>words.indexOf(w));
  if (/\b(?:no somos|ya no|en vez de|no quiero|no deseo|cancelar|vuelos?|pasajes?|restaurantes?|taxis?|mesas?|tareas?)\b/.test(text)) return false;
  const total = Number(text.match(/\b(\d+)\s+(?:personas?|huespedes?|guests?|pessoas?|personnes?)\b/)?.[1] || 0);
  const adults = Number(text.match(/\b(\d+)\s+(?:adultos?|adults?|adultes?)\b/)?.[1] || 0);
  const children = Number(text.match(/\b(\d+)\s+(?:ninos?|menores?|bebes?|children|enfants?|criancas?)\b/)?.[1] || 0);
  // “Del 2 al 8 de enero” is six nights even without a year. Do not
  // infer a change of month, or interpret a range of ages as dates.
  const range = text.match(/\bdel?\s+(\d{1,2})\s+al?\s+(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/);
  const days = {febrero:29,abril:30,junio:30,septiembre:30,noviembre:30};
  const duration = range && Number(range[1]) > 0 && Number(range[2]) <= (days[range[3]] ?? 31)
    ? Math.max(0, Number(range[2])-Number(range[1])) : 0;
  const nights = duration || Number(text.match(/\b(\d+)\s+(?:noches?|nights?|nuits?|noites?)\b/)?.[1] || 0);
  const dates = [...text.matchAll(/\b(\d{4}-\d\d-\d\d|\d\d?\/\d\d?\/\d{4})\b/g)]
    .map(([d])=>d.includes("/") ? d.split("/").reverse().map(x=>x.padStart(2,"0")).join("-") : d);
  return exceedsLimit({adults:Math.max(total,adults+children),nights,
    arrival:dates.length===2?dates[0]:null,departure:dates.length===2?dates[1]:null},limits);
}

export function specialStay(lang="es") {
  const prompt = {
    es:"Nuestro administrador te ayudará por este chat con una propuesta personalizada. 😊 Si falta algún dato, déjanos tu nombre, contacto, fechas de entrada y salida, número de noches, adultos y menores con sus edades.",
    en:"Our manager can prepare a personalized proposal here. Please share any missing details: name, contact, arrival and departure, nights, adults and children with ages.",
    pt:"Nossa equipe pode preparar uma proposta personalizada aqui. Informe os dados que faltam: nome, contato, entrada e saída, noites, adultos e crianças com idades.",
    fr:"Notre équipe peut préparer une offre personnalisée ici. Merci de compléter les informations manquantes : nom, contact, arrivée et départ, nuits, adultes et enfants avec leurs âges."
  };
  return {mode:"special_stay",reply:prompt[lang] || prompt.es,deterministic:true,responseId:null};
}
