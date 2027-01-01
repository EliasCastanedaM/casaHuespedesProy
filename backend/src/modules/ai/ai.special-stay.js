// A group-rate threshold does not authorize an automatic handoff.
export function approvedLimits(rules) {
  const rule = rules?.grupos_8;
  const config = rule?.review_status === "verified" && rule.active !== false ? rule.config : {};
  const positive = n => Number.isSafeInteger(n) && n > 0 ? n : null;
  return {maxGuests:positive(config?.max_regular_guests), maxNights:positive(config?.max_regular_nights)};
}

const validDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().slice(0,10) === x;

export function pastArrivalQuestion(arrival, today, lang="es") {
  if (!today || !validDate(arrival) || arrival >= today) return null;
  const prompts = {
    es:"Esa fecha de llegada ya pasó. ¿Me confirmas las fechas de entrada y salida, incluido el año?",
    en:"That arrival date has passed. Could you confirm check-in and check-out, including the year?",
    pt:"Essa data de chegada já passou. Pode confirmar a entrada e a saída, incluindo o ano?",
    fr:"Cette date d’arrivée est passée. Pouvez-vous confirmer les dates d’arrivée et de départ, année comprise ?"
  };
  return prompts[lang] || prompts.es;
}

export function exceedsLimit(stay, {maxGuests,maxNights}) {
  if (!stay) return false;
  const guests = (stay.adults || 0) + (stay.ages?.length || 0);
  const nights = validDate(stay.arrival) && validDate(stay.departure)
    ? (Date.parse(stay.departure)-Date.parse(stay.arrival))/86400000 : stay.nights;
  return Boolean((maxGuests > 0 && guests > maxGuests) || (maxNights > 0 && nights > maxNights));
}

const months = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
const pad = n => String(n).padStart(2,"0");
const isoDay = (day, month, year) => year+"-"+pad(month)+"-"+pad(day);

// Only resolve complete dates for the past-arrival check. A yearless range may establish a
// minimum duration for routing, but never supplies a guessed booking year.
export function explicitRange(message) {
  const text = String(message).toLowerCase().replace(/\s+/g," ");
  const dates = [...text.matchAll(/\b(\d{4}-\d\d-\d\d|\d\d?\/\d\d?\/\d{4})\b/g)]
    .map(([d])=>d.includes("/") ? isoDay(...d.split("/")) : d);
  if (dates.length===2) return {arrival:dates[0],departure:dates[1]};
  const numeric = text.match(/\b(\d{1,2})\/(\d{1,2})\s*(?:al?|[-–])\s*(\d{1,2})\/(\d{1,2})\b(?!\/)/);
  if(numeric) return minimumDuration(numeric[1],Number(numeric[2]),numeric[3],Number(numeric[4]));
  const range = text.match(/\bdel? (\d{1,2})(?: (?:de )?([a-z]+)\.?(?: (?:del? )?(\d{4}))?)? al? (\d{1,2}) (?:de )?([a-z]+)\.?(?: (?:del? )?(\d{4}))?\b/);
  if (!range) return {};
  const [,from,month1,year1,to,month2,year2] = range;
  const month = value => months.findIndex(m=>m===value || m.slice(0,3)===value)+1;
  const first = month(month1 || month2), last = month(month2);
  if (!first || !last) return {};
  if (year2 && (year1 || first===last)) {
    return {arrival:isoDay(from,first,year1 || year2),departure:isoDay(to,last,year2)};
  }
  return minimumDuration(from,first,to,last);
}

function minimumDuration(from,first,to,last) {
  // Check a common and a leap year. A range spanning February may differ by a day.
  const durations=[];
  for (const year of [2000,2001]) {
    const start=isoDay(from,first,year), end=isoDay(to,last,year+Number(last<first));
    if (validDate(start) && validDate(end)) durations.push((Date.parse(end)-Date.parse(start))/86400000);
  }
  return durations.length ? {nights:Math.max(0,Math.min(...durations))} : {};
}

// Resolve clear quantities before the reservation menu. A total and its
// breakdown describe the same group. Count only additive child categories.
export function explicitExcess(message, limits) {
  if (!limits.maxGuests && !limits.maxNights) return false;
  const words = ["cero","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce"];
  let text = String(message).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/\s+/g," ").trim()
    .replace(/\bcada un[ao]\b/g,"cada familia")
    .replace(/\b(?:un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b/g,w=>w==="un"||w==="una"?1:words.indexOf(w));
  // A correction may follow its replacement number instead of preceding it.
  text=text.replace(/\b(?:somos|seremos) (\d{1,2})(?: personas?| huespedes?)?[, ]+me equivoque\b/g,"corrijo $1 personas")
    .replace(/\b(?:bajamos|subimos|aumentamos|reducimos el grupo) a (\d{1,2})(?: personas?| huespedes?)?(?=[.!?, ]*$| por \d+ noches?)/g,"corrijo $1 personas")
    .replace(/\badulta(s?)\b/g,"adulto$1")
    .replace(/(?:,\s*|\s+)(?:y )?se (?:suma|agrega|une|anade)n? (\d+) (?=adultos?|personas?|huespedes?|nin[oa]s?|bebes?|menores?)/g," mas $1 ")
    .replace(/\by (\d+) (adultos?|personas?|huespedes?) (?:adicional(?:es)?|mas)\b/g,"mas $1 $2")
    .replace(/\b(somos|seremos|para|corrijo|perdon|finalmente|al final)([, ]+)(\d{1,2}) en total\b/g,"$1$2$3 personas")
    .replace(/\b(?:mi|nuestro|nuestra) (bebe|hijo|hija)\b/g,"1 $1")
    .replace(/\b(?:solo )?(?:vamos|iremos|vendremos|viajamos|viajaremos|llegaremos|asistiremos|quedamos|quedaremos) (?:a ser )?(\d+)(?=[.!?,]*$| por \d+ noches?\b| en total\b| personas?\b| adultos?\b)/g,"somos $1")
    .replace(/\b(\d+) (?:familias|grupos) de (\d+) personas\b(?! en total)(?: cada (?:familia|grupo))?/g,(_,groups,size)=>Number(groups)*Number(size)+" personas");
  // Convert units before resolving corrections. Ages are not guest counts.
  text=text.replace(/\b(\d+) (?:parejas?|matrimonios?)\b/g,(_,n)=>2*Number(n)+" adultos")
    .replace(/\b(\d+) mayores\b(?! de \d)/g,"$1 adultos");
  // Keep hotel facts before a separate request for transport or a restaurant.
  text = text.split(/\s+(?:y |tambien |ademas )(?:tambien )?(?:necesito|quiero|busco|quisiera|deseo) (?:1 |el )?(?:taxi|vuelo|pasaje|restaurante|mesa)\b/)[0];
  // Replace the corrected dimension, not the entire stay. A change in headcount
  // must not erase a valid date range, and a change of nights must not erase guests.
  let guestsText=text, nightsText=text;
  for (const segment of text.split(/\b(?:perdon|disculpa|corrijo|correccion|cambio de planes|mejor dicho|en realidad|finalmente|ahora(?= (?:solo |solamente )?(?:somos|seremos))|al final)\b/).slice(1)) {
    const corrected=segment.replace(/^[ ,.:;]+/,"").replace(/^(?:solo|solamente) /,"");
    if (/\b(?:somos|seremos|para) \d+(?!\d| noches?)\b|\b\d+ (?:personas?|huespedes?|adultos?)\b/.test(corrected) || /^\d{1,2}(?: en total)?[.!]?$/.test(corrected)) guestsText=corrected;
    if (/\b\d+ noches?\b/.test(corrected) || /\bdel? \d+/.test(corrected)) nightsText=corrected;
  }
  if (/\b(?:no somos|ya no|en vez de|no quiero|no deseo|cancelar|vuelos?|pasajes?|restaurantes?|taxis?|mesas?|tareas?)\b/.test(text)) return false;
  // A later explicit headcount supersedes the original count. Keep dates
  // and duration independent, and do not treat partial arrivals as totals.
  const revised=/\b(?:pero |se (?:bajo|bajaron|retiro|retiraron) \d+[, ]+)(?:solo )?(?:somos|seremos) (\d{1,2})(?: personas?)?(?: en total)?(?=[.! ]*$| por \d+ noches?\b)/;
  const finalCount=guestsText.match(revised);
  if(finalCount) guestsText=finalCount[1]+" personas";
  // Extensions change duration independently of headcount corrections.
  const addNights=(_,base,extra)=>(Number(base)+Number(extra))+" noches";
  nightsText=nightsText
    .replace(/\b(\d+) noches? (?:mas|\+) (\d+) noches?\b/g,addNights)
    .replace(/\b(\d+) noches? y (\d+) noches? (?:adicional(?:es)?|extra[s]?|mas)\b/g,addNights);
  // Mixed units require explicit addition. In particular,
  // "8 personas, 5 adultos y 3 niños" is a breakdown, not 16 people.
  const sum=/\b(\d+) (adultos?|personas?|huespedes?)\s*(?:y|mas|\+)\s*(?:otr[oa]s? )?(\d+) (adultos?|personas?|huespedes?)\b/g;
  for(let i=0;i<6;i++){
    const joined=guestsText.replace(sum,(all,a,u,b,v)=>{
      const adult=u.startsWith("adult");
      if(adult!==v.startsWith("adult") && !/(?:\bmas\b|\+)/.test(all))return all;
      return (Number(a)+Number(b))+(adult?" adultos":" personas");
    });
    if(joined===guestsText)break;
    guestsText=joined;
  }
  const count = guestsText.match(/\b(\d+) (?:personas?|huespedes?|guests?|pessoas?|personnes?)\b/);
  const total = Number(count?.[1] ?? guestsText.match(/\b(?:somos|seremos|reservar para|familia de|grupo de) (\d{1,2})(?=[.!?,]*$| por \d+ noches?\b| del? \d)/)?.[1]
    ?? (guestsText!==text ? guestsText.match(/^(\d{1,2})[.!]?$/)?.[1] : 0) ?? 0);
  const adults = Number(guestsText.match(/\b(\d+) (?:adultos?|adults?|adultes?)\b/)?.[1] || 0);
  const minors = [...guestsText.matchAll(/\b(\d+) (?:nin[oa]s?|menor(?:es)?|bebes?|hij[oa]s?|children|enfants?|criancas?)\b/g)];
  let children = 0, end;
  for (const part of minors) {
    if (end !== undefined && !/^(?: de \d+ anos?)? *(?:,|y|e|\+|mas|and) *$/.test(guestsText.slice(end,part.index))) break;
    children += Number(part[1]);
    end = part.index + part[0].length;
  }
  // "8 personas y un bebé adicional" differs from "8 personas, incluido un bebé".
  const extra = count && minors.length && /^(?: y | mas | \+ )$/.test(
    guestsText.slice(count.index+count[0].length,minors[0].index));
  const guests=Math.max(adults+children,total+(extra ? children : 0));
  const range = explicitRange(nightsText);
  const week = /\b(?:por |durante |para |quedarnos |reservar |^)1 semana\b/.test(nightsText)
    && !/\b(?:aprox\w*|quizas|tal vez|casi|menos de|alrededor de|dentro de|de aqui a|en 1 semana)\b/.test(nightsText);
  const nights = range.nights || Number(nightsText.match(/\b(\d+) (?:noches?|nights?|nuits?|noites?)\b/)?.[1] || (week?7:0));
  return exceedsLimit({...range,adults:guests,nights},limits);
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
