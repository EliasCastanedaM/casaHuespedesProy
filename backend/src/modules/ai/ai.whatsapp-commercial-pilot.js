// Isolated commercial pilot for the WhatsApp test number.
// The draft rates are the owner's December instructions, not a change to
// the production tariff or to the reservation engine.
const TEST_PHONE_ID = "1553157227877071";
const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const digits = value => String(value ?? "").replace(/\D/g,"");
export function pilotEnabled({channel, externalUserId}, config = process.env) {
  const recipient = digits(config.CHP_WHATSAPP_PILOT_RECIPIENT);
  return config.CHP_WHATSAPP_COMMERCIAL_PILOT === "true" &&
    config.WHATSAPP_PHONE_NUMBER_ID === TEST_PHONE_ID &&
    channel === "whatsapp" && /^51\d{9}$/.test(recipient) &&
    digits(externalUserId) === recipient;
}
export const PILOT_ROOMS = Object.freeze([
  {name:"Matrimonial Estándar", price:120, adults:2, children:0, beds:"1 cama de 2 plazas"},
  {name:"Matrimonial Ejecutiva", price:140, adults:2, children:0, beds:"1 cama de 2 plazas"},
  {name:"Doble", price:160, adults:2, children:1, beds:"2 camas de 1½ plazas"},
  {name:"Triple", price:190, adults:3, children:1, beds:"3 camas de 1½ plazas"},
  {name:"Familiar", price:240, adults:4, children:2, beds:null},
].map(Object.freeze));
const caveat = "Tarifas base por noche; el administrador confirma el importe final y la disponibilidad. No es una reserva.";
const money = room => "S/ " + room.price;
const capacity = room => room.children
  ? room.adults + " adultos o " + room.adults + " adultos + " + room.children + (room.children === 1 ? " niño menor de 8 años" : " niños menores de 8 años")
  : "1 o 2 personas";
const describe = room => room.name + ": " + money(room) + " por noche (" + capacity(room) + ").";
const result = (reply, mode="pilot_commercial_information") => ({reply,responseId:null,deterministic:true,mode});
const manual = reply => result(reply,"human_review_required");
export function pilotCommercialReply(message) {
  const t = normalize(message);
  if (!t || t.length > 600 || /\b(?:tarea|ensayo|programacion|codigo|restaurantes?|vuelos?|pasajes?|museos?)\b/.test(t)) return null;
  const price = /\b(?:precios?|tarifas?|cuanto (?:cuesta|sale|vale|cobran)|costo|cotiz(?:ar|acion))\b/.test(t);
  const room = /\b(?:habitacion(?:es)?|matrimonial(?:es)?|doble(?:s)?|triple(?:s)?|familiar(?:es)?|alojar(?:nos|me)?|hospedaje)\b/.test(t);
  const discount = /\b(?:descuentos?|rebajas?|regatear|(?:bajar|mejorar) (?:el )?precio)\b/.test(t);
  const negatedDiscount = /\b(?:sin|no (?:quiero|necesito|busco))\s+(?:un(?:a)?\s+)?(?:descuento|rebaja)\b/.test(t);
  if (discount && !negatedDiscount) return manual("Las rebajas las evalúa el administrador de Casa Huéspedes. Le derivaré esta conversación para que pueda atenderte por aquí. 😊");
  const booking = /\b(?:quiero|quisiera|deseo|necesito|podemos|puedo|vamos a)\s+(?:hacer\s+una\s+reserva|reservar|bloquear)\b/.test(t);
  if (booking) return manual("Con gusto. Indícame las fechas de ingreso y salida y cuántos adultos y niños viajarán (con sus edades). El administrador verificará la disponibilidad y gestionará la reserva por este chat. 😊");
  const availability = /\b(?:disponibilidad|disponibles?|hay (?:una |alguna |habitaciones? )?(?:habitacion|cuartos?|doble|triple|familiar|matrimonial))\b/.test(t);
  // Do not replace inventory, booking-state, policy or payment flows.
  if (availability || /\b(?:mi reserva|mi pago|reembolso|cancelar|modificar|cambiar|politica|mascotas?|perros?|gatos?)\b/.test(t)) return null;
  const compare = /\b(?:diferencias?|compar(?:ar|acion|a)|que cambia)\b/.test(t);
  if (compare && /\bmatrimonial\b/.test(t) && /\bestandar\b/.test(t) && /\bejecutiva\b/.test(t)) {
    return result("Matrimonial Estándar: 1 cama de 2 plazas. " + money(PILOT_ROOMS[0]) + " por noche.\nMatrimonial Ejecutiva: 1 cama de 2 plazas. " + money(PILOT_ROOMS[1]) + " por noche.\nAmbas tienen la misma capacidad. No tengo una diferencia de metraje confirmada.\n\n" + caveat);
  }
  const count = (kind) => {
    const m=t.match(new RegExp("\\b(\\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis)\\s+(?:"+kind+")\\b"));
    if (!m) return null;
    return ({un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6})[m[1]] ?? Number(m[1]);
  };
  const adults=count("adultos?");
  const kids=count("nin[oa]s?|menores?|hij[oa]s?");
  if (adults !== null && kids !== null && (room || price || /\brecomiend/.test(t))) {
    const agePart=t.match(/\b(?:nin[oa]s?|menores?|hij[oa]s?)\s+(?:de\s+)?((?:\d{1,2}\s*(?:,\s*|y\s+|e\s+)?)+)\s*anos\b/);
    const ages=(agePart?.[1].match(/\d+/g) ?? []).map(Number);
    if (kids > 0 && (ages.length !== kids || ages.some(a=>a>=8))) {
      return result("Para recomendar una habitación, necesitamos confirmar las edades de los niños y su capacidad. El administrador puede revisar el caso antes de confirmar el precio.");
    }
    const selected = PILOT_ROOMS.find(r => r.children >= kids && r.adults >= adults);
    if (!selected) return result("Por la composición del grupo, el administrador debe confirmar una alternativa de habitaciones y el precio antes de reservar.");
    return result("Te recomiendo la habitación " + selected.name + ". " + describe(selected) + "\n\n" + caveat);
  }
  if (price && room) {
    const named = PILOT_ROOMS.filter(r => {
      if(r.name.startsWith("Matrimonial")) return /\bmatrimonial(?:es)?\b/.test(t) && (!/\b(?:estandar|ejecutiva)\b/.test(t) || t.includes(normalize(r.name.split(" ").at(-1))));
      return new RegExp("\\b"+normalize(r.name)+"(?:s|es)?\\b").test(t);
    });
    const selected = named.length ? named : PILOT_ROOMS;
    return result("Estas son las tarifas base:\n\n"+selected.map(describe).join("\n")+"\n\n"+caveat);
  }
  return null;
}
