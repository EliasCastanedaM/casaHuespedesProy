import { acceptsReservationOffer, reservationOfferQuestion } from "./ai.reservation-consent.js";
import { CHILD_POLICY_VERSION, CHILD_NIGHTLY_SUPPLEMENT, guestComposition, categoryBedPlan } from '../rooms/guestComposition.js';
import { appendRoomInvitation } from './ai.room-invitation.js';
import { isTariffProposalActive, getConfirmedTariff, hasConfirmedTariffForCategory } from '../commercial/tariffProposal.service.js';
import { normalizeRoomPreferences, collectRoomPreferences, hasRoomPreferences, roomPreferenceMatch, roomFeatures, roomPreferenceLabel } from "../rooms/roomPreferences.js";

// All monetary operations use integer cents. These details stay in the backend.
const clean = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const cents = (n) => Math.round(Number(n) * 100);
const money = (n) => "S/ " + Number(n).toFixed(2);

export function isCheaperRequest(message) {
  return /\b(?:mas (?:barat[oa]|economic[oa])|menos (?:car[oa]|costos[oa])|bajar (?:el )?precio|otra mas barata|cheaper|less expensive|mais barato|moins cher)\b/.test(clean(message));
}

export function isPriceVariationInquiry(message) {
  const s = clean(message);
  return /\b(?:precio|precios|tarifa|tarifas|price|prices)\b/.test(s) &&
    /\b(?:persona|personas|huespedes|people|guests)\b/.test(s) &&
    /\b(?:cambia|cambian|diferencia|diferentes|varia|varian|depende|dependen|different|vary)\b/.test(s);
}

export function priceVariationReply() {
  return "El precio varía según la categoría elegida y la cantidad de huéspedes. Cuando viajan niños, también tomamos en cuenta sus edades para calcular el importe de la estadía. 😊";
}

export function acceptsQuote(message) { return acceptsReservationOffer(message); }

export function hasOccupancyRates(categories) {
  if (isTariffProposalActive()) return categories.some(c => hasConfirmedTariffForCategory(c.slug));
  return categories.some((c) => c.occupancy_rates && Object.keys(c.occupancy_rates).length > 0);
}

export function processingQuoteReply(language = "es") {
  return ({
    es: "Estoy revisando qué categoría se ajusta mejor a tu grupo y calculando el importe de la estadía. En un momento te respondo. 😊",
    en: "I'm checking which room category best fits your group and calculating the total for your stay. I'll reply shortly. 😊",
    pt: "Estou verificando a categoria mais adequada ao grupo e calculando o valor da estadia. Já respondo. 😊",
    fr: "Je vérifie la catégorie adaptée à votre groupe et calcule le montant du séjour. Je vous réponds dans un instant. 😊",
  })[language] || processingQuoteReply("es");
}

export function quoteForCategory(category, state) {
  // Missing confirmations are not zero. In particular, Number(null) === 0
  // must never silently mean "no children" or "no pets".
  if (!state || ["adults", "children", "pets"].some(key => state[key] == null)) return null;
  const adults = Number(state.adults);
  const children = Number(state.children);
  const ages = Array.isArray(state.child_ages) ? state.child_ages : [];
  const pets = Number(state.pets);
  const guests = adults + children;
  const party = guestComposition(state);
  const bedPlan = categoryBedPlan(category, state);
  if (!Number.isInteger(adults) || adults < 1 || !Number.isInteger(children) || children < 0 ||
      !Number.isInteger(pets) || pets < 0 || ages.length !== children ||
      ages.some((age) => !Number.isInteger(age) || age < 0 || age > 17) ||
      !party || !bedPlan.fits || guests >= 8) return null;
  const checkIn = Date.parse(state.check_in + "T00:00:00Z");
  const checkOut = Date.parse(state.check_out + "T00:00:00Z");
  const nights = (checkOut - checkIn) / 86_400_000;
  if (!Number.isInteger(nights) || nights < 1 || nights > 365) return null;
  if (isTariffProposalActive()) {
    const proposed = getConfirmedTariff(category,{...state,adults,children,child_ages:ages});
    if (!proposed) return null; // Never fall back to the previous price after activation.
    const petNightly = pets * 20;
    return {
      category_slug: category.slug, category_name: category.name, capacity: Number(category.capacity),
      guests, priced_adults: party.pricedAdults, discounted_children: party.supplemented,
      adult_base_amount: proposed.adultAmount, child_supplement_amount: proposed.childAmount,
      minimum_adjustment_amount: proposed.base - proposed.adultAmount - proposed.childAmount,
      child_cap_applied: false, child_policy_version: CHILD_POLICY_VERSION,
      shared_children: bedPlan.shared_children, sharing_assumed: bedPlan.sharing_assumed,
      required_bed_places: bedPlan.required_places, parent_bed_size: bedPlan.parent_bed_size,
      parents_share_one_half_bed: bedPlan.parents_share_one_half_bed,
      bed_description: category.bed_description || null,
      nightly_amount: proposed.total_amount / nights, pet_nightly_amount: petNightly,
      total_nightly_amount: proposed.total_amount / nights + petNightly,
      min_nightly_amount: proposed.min_nightly_amount + petNightly,
      max_nightly_amount: proposed.max_nightly_amount + petNightly,
      nightly_breakdown: proposed.nightly, nights,
      total_amount: proposed.total_amount + petNightly * nights,
      check_in: state.check_in, check_out: state.check_out, pets,
      child_bed_review_required: ages.some(age => age <= 4),
      rate_signature: JSON.stringify([proposed.signature,category.capacity,category.bed_description]),
    };
  }
  const rates = category.occupancy_rates || {};
  const pricedAdults = party.pricedAdults;
  const discountedChildren = party.supplemented;
  const adultRate = cents(rates[pricedAdults]);
  if (!Number.isSafeInteger(adultRate) || adultRate <= 0) return null;
  const childSupplement = cents(CHILD_NIGHTLY_SUPPLEMENT) * discountedChildren;
  const lodging = adultRate + childSupplement;
  const petNightly = pets * 2000;
  return {
    category_slug: category.slug, category_name: category.name, capacity: Number(category.capacity),
    guests, priced_adults: pricedAdults, discounted_children: discountedChildren,
    adult_base_amount: adultRate / 100, child_supplement_amount: childSupplement / 100,
    child_cap_applied: false,
    child_policy_version: CHILD_POLICY_VERSION,
    shared_children: bedPlan.shared_children, sharing_assumed: bedPlan.sharing_assumed,
    required_bed_places: bedPlan.required_places,
    parent_bed_size:bedPlan.parent_bed_size,parents_share_one_half_bed:bedPlan.parents_share_one_half_bed, bed_description: category.bed_description || null,
    nightly_amount: lodging / 100, pet_nightly_amount: petNightly / 100,
    total_nightly_amount: (lodging + petNightly) / 100,
    nights, total_amount: (lodging + petNightly) * nights / 100,
    check_in: state.check_in, check_out: state.check_out,
    pets, child_bed_review_required: ages.some((age) => age <= 4),
    rate_signature: JSON.stringify([CHILD_POLICY_VERSION, category.slug, category.occupancy_rates, category.capacity, category.bed_description]),
  };
}

export function selectOccupancyQuote(categories, state, { cheaper = false, explicitCategory = false } = {}) {
  const guests = Number(state.adults) + Number(state.children);
  const active = categories.filter(c => c.is_active !== false && categoryBedPlan(c,state).fits &&
    (!isTariffProposalActive() || hasConfirmedTariffForCategory(c.slug)));
  if (!active.length || guests >= 8) return { quote: null, reason: "multiple_rooms" };
  let fitting = active;
  if (explicitCategory && state.category_slug) {
    const requested = active.find(c => c.slug === state.category_slug);
    if (requested) fitting = [requested];
    else return { quote: null, reason: "category_capacity" };
  }
  const bedPreference = list => list.filter(c => {
    const plan=categoryBedPlan(c,state);
    if(state.bed_preference === 'separate' && plan.required_places <= 2) return c.slug === 'doble';
    if(state.bed_preference === 'matrimonial' && plan.required_places <= 2) return c.slug !== 'doble';
    return true;
  });
  fitting=bedPreference(fitting);
  const categoryOrder=['matrimonial','matrimonial-ejecutiva','doble','triple','familiar','familiar-2'];
  const rank=(a,b)=>Number(a.capacity)-Number(b.capacity)||Number(a.price_per_night)-Number(b.price_per_night)||categoryOrder.indexOf(a.slug)-categoryOrder.indexOf(b.slug);
  const availableTiers=list=>list.filter(c=>!Array.isArray(c.available_rooms)||c.available_rooms.length>0).sort(rank).slice(0,3);
  const upgrade = list => state.larger_category && guests <= 2 ? list.filter(c=>Number(c.capacity)>2) : list;
  fitting=upgrade(fitting);
  const preferences = normalizeRoomPreferences(state.room_preferences || collectRoomPreferences(state.preferences));
  if(!explicitCategory && !preferences.floor && !state.larger_category)fitting=availableTiers(fitting);
  const hasAvailability = active.some(c=>Array.isArray(c.available_rooms));
  const selectRooms = (list,prefs) => list.map(c=>({
    ...c,
    matching_rooms: Array.isArray(c.available_rooms)
      ? c.available_rooms.filter(room=>roomPreferenceMatch(room,prefs,{allowUnverifiedWindow:true})) : null,
  })).filter(c=>c.matching_rooms === null || c.matching_rooms.length>0);
  let candidates = selectRooms(fitting,preferences);
  if(!explicitCategory)candidates=candidates.sort(rank).slice(0,3);
  // In isolated calculator use, metadata may be absent. Runtime always supplies
  // physical-room availability and never infers a view from a whole category.
  if(!hasAvailability && hasRoomPreferences(preferences)) {
    const requested = roomPreferenceLabel(preferences).split(";").map(v=>v.trim()).filter(Boolean);
    candidates=candidates.filter(c=>requested.every(p=>clean([c.name,c.description,c.bed_description].join(" ")).includes(p)));
  }
  let fallback = false;
  if(!candidates.length && hasAvailability) {
    fallback=true;
    const relaxed = preferences.near_window ? {near_window:true} : {};
    const alternatives=availableTiers(upgrade(bedPreference(active)));
    candidates=selectRooms(alternatives,preferences);
    if(!candidates.length)candidates=selectRooms(alternatives,relaxed);
    if(preferences.floor)candidates=candidates.map(c=>({...c,matching_rooms:c.matching_rooms.filter(r=>roomFeatures(r).floor!=null)})).filter(c=>c.matching_rooms.length);
  }
  let quotes=candidates.map(c=>{
    const quote=quoteForCategory(c,state);
    if(!quote)return null;
    if(c.matching_rooms) {
      const room=c.matching_rooms.find(r=>roomFeatures(r).near_window===true)||c.matching_rooms[0];
      const features=roomFeatures(room);
      const effective=fallback ? normalizeRoomPreferences({view:features.view,near_window:preferences.near_window,floor:features.floor}) : preferences;
      Object.assign(quote,{
        room_preferences:effective,
        preference_fallback:fallback,
        requested_room_preferences:preferences,
        actual_view:features.view,
        actual_floor:features.floor,
        larger_category:state.larger_category===true,
        sea_second_row:features.view==="sea" && /segunda fila/.test(clean(room.view_type)),
        window_verification_required:preferences.near_window===true && features.near_window===null,
        internal_assignment:{room_id:Number(room.id),room_number:room.room_number||null,view_type:room.view_type||null},
      });
    }
    return quote;
  }).filter(Boolean);
  if (Number(state.max_nightly_budget) > 0) quotes = quotes.filter((q) => q.total_nightly_amount <= Number(state.max_nightly_budget));
  if (!quotes.length) return { quote: null, reason: state.max_nightly_budget ? "budget" : hasAvailability ? "no_availability" : "rates_unavailable" };
  const order=['matrimonial','matrimonial-ejecutiva','doble','triple','familiar','familiar-2'];
  quotes.sort((a,b)=>a.capacity-b.capacity || a.total_nightly_amount-b.total_nightly_amount ||
    order.indexOf(a.category_slug)-order.indexOf(b.category_slug));
  const quote = quotes[0];
  if (cheaper && state.pricing_quote && quote.total_nightly_amount >= state.pricing_quote.total_nightly_amount) {
    return { quote, reason: "no_lower_price" };
  }
  return { quote, alternatives: explicitCategory ? [] : quotes.slice(1,3), reason: null };
}

export function formatOccupancyQuote(quote, language = "es", { noLowerPrice = false, alternatives = [], requireChoice = false, includeRoomInvitation = true } = {}) {
  const labels = {
    es: { night: 'por noche', total: 'Total', nights: 'noche(s)', noLower: 'No hay una opción compatible más económica.' },
    en: { night: 'per night', total: 'Total', nights: 'night(s)', noLower: 'There is no lower-priced suitable option.' },
    pt: { night: 'por noite', total: 'Total', nights: 'noite(s)', noLower: 'Não há opção compatível mais econômica.' },
    fr: { night: 'par nuit', total: 'Total', nights: 'nuit(s)', noLower: "Il n’y a pas d’option adaptée moins chère." },
  }[language];
  if (!labels) return formatOccupancyQuote(quote, 'es', { noLowerPrice, alternatives, requireChoice, includeRoomInvitation });
  const view = [
    quote.actual_view ? roomPreferenceLabel({view:quote.actual_view},language) +
      (quote.sea_second_row ? ({es:" desde segunda fila",en:" from the second row",pt:" da segunda fileira",fr:" depuis la deuxième rangée"})[language] || "" : "") : "",
    quote.actual_floor ? roomPreferenceLabel({floor:quote.actual_floor},language) : "",
  ].filter(Boolean).join("; ");
  const requested=roomPreferenceLabel(quote.requested_room_preferences,language);
  const prefix=quote.preference_fallback ? ({
    es:"Para esas fechas, la opción solicitada" + (requested ? " con " + requested : "") + " no figura disponible en nuestro registro. Te propongo una alternativa de capacidad adecuada" + (view ? " con " + view : "") + ". ",
    en:"The requested option" + (requested ? " with " + requested : "") + " is not available in our records for those dates. Here is a suitable alternative" + (view ? " with " + view : "") + ". ",
    pt:"A opção solicitada não consta disponível para essas datas. Proponho uma alternativa com capacidade adequada" + (view ? " e " + view : "") + ". ",
    fr:"L'option demandée n'est pas disponible dans notre registre à ces dates. Voici une autre catégorie adaptée" + (view ? ", " + view : "") + ". ",
  })[language] || "" : "";
  const quotes = !noLowerPrice && !quote.preference_fallback && !quote.window_verification_required
    ? [quote, ...alternatives] : [quote];
  const rows = quotes.map((item, index) =>
    (quotes.length > 1 ? (index + 1) + ') ' : '') + item.category_name +
    (item.actual_floor && (quote.requested_room_preferences?.floor || quote.room_preferences?.floor) ? ' · '+roomPreferenceLabel({floor:item.actual_floor},language) : '') +
    ' · ' + (item.min_nightly_amount != null && item.min_nightly_amount !== item.max_nightly_amount
      ? money(item.min_nightly_amount) + '–' + money(item.max_nightly_amount) : money(item.total_nightly_amount)) + ' ' + labels.night +
    '. ' + labels.total + ' ' + item.nights + ' ' + labels.nights + ': ' + money(item.total_amount) + '.');
  if (noLowerPrice) rows.push(labels.noLower);
  const choiceQuestion = ({
    es: "¿Cuál de estas categorías prefieres? Indícame el nombre o número de opción.",
    en: "Which room category do you prefer? Reply with its name or option number.",
    pt: "Qual categoria prefere? Indique o nome ou número da opção.",
    fr: "Quelle catégorie préférez-vous ? Indiquez son nom ou son numéro.",
  })[language];
  const upgradeNote=quote.larger_category ? ({
    es:'Estas categorías tienen mayor capacidad; no tenemos medidas confirmadas de las habitaciones.\n',
    en:'These categories have greater capacity; we do not have confirmed room measurements.\n',
    pt:'Estas categorias têm maior capacidade; não temos medidas confirmadas dos quartos.\n',
    fr:"Ces catégories ont une capacité supérieure ; les dimensions des chambres ne sont pas confirmées.\n",
  })[language] : '';
  const summary=upgradeNote + prefix + rows.join('\n');
  return (includeRoomInvitation ? appendRoomInvitation(summary, language) : summary) + '\n\n' +
    (requireChoice ? choiceQuestion : reservationOfferQuestion(language));
}
