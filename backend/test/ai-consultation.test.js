import { welcomeLinks, HOTEL_WEBSITE } from "../src/modules/ai/ai.welcome-links.js";
import test from "node:test";
import assert from "node:assert/strict";
import {CONSULTATION_WELCOME,consultationEnabled,REFERENCE_RATES,referenceRateReply as reference,seaViewReferenceReply as sea,officialHotelLinks,directManualIntent,manualConsultation,consultationPrompt} from "../src/modules/ai/ai.consultation.js";
// Synthetic fixture deliberately differs from production. No fallback prices in the agent.
const rates=REFERENCE_RATES.map((r,i)=>({...r,night:[120,140,160,190,240,240][i],active_quantity:2,capacity:"2 personas"}));
const referenceRateReply=q=>reference(q,rates);
const seaViewReferenceReply=q=>sea(q,rates);
test("consultation mode enabled and no hardcoded base rates",()=>{
 assert.equal(consultationEnabled({}),false);
 assert.equal(consultationEnabled({CHP_CONSULTATION_ONLY:"true"}),true);
 assert.ok(REFERENCE_RATES.every(r=>!("night" in r)));
 assert.equal(reference("Precio de la doble"),null);
 assert.equal(new Set(REFERENCE_RATES.map(r=>r.slug)).size,6);
});
test("reference pricing is direct, not a reservation",()=>{
 const r=referenceRateReply("¿Cuáles son los precios por noche de todas las habitaciones?");
 assert.match(r.reply,/Doble - 2 Camas: S\/ 160/);
 assert.match(r.reply,/Triple - 3 Camas: S\/ 190/);
 assert.match(r.reply,/Familiar 1: S\/ 240/);
 assert.match(r.reply,/Familiar 2: S\/ 240/);
 assert.match(r.reply,/referenciales/);
 assert.equal(r.mode,"consultation_information");
});
test("selected category prices and no legacy amounts",()=>{
 assert.match(referenceRateReply("¿Cuánto cuesta la doble?").reply,/S\/ 160/);
 assert.match(referenceRateReply("Precio de la familiar 2").reply,/Familiar 2/);
 assert.doesNotMatch(referenceRateReply("Precio de la familiar 2").reply,/Familiar 1/);
});
test("compound and occupancy requests are not truncated by price shortcut",()=>{
 for(const q of ["precio de doble y desayuno","precio para dos adultos y un niño en la doble","precio triple para 3 noches","precio de la doble y quiero reservar"]) assert.equal(referenceRateReply(q),null);
});
test("explicit management escalates and no false booking confirmation",()=>{
 for(const q of ["Quiero reservar una habitación","Quisiera hacer una reserva","Quiero cancelar mi reserva","Ya pagué","Quiero hablar con el administrador"])assert.equal(directManualIntent(q),true,q);
 for(const q of ["No quiero reservar","Quiero reservar pero cuánto cuesta la habitación","¿Qué servicios tienen?"])assert.equal(directManualIntent(q),false,q);
 assert.equal(manualConsultation().mode,"human_review_required");
 assert.match(manualConsultation().reply,/No se ha realizado ninguna reserva nueva/);
});
test("mode contract overrides historical booking and occupancy rules",()=>{
 const p=consultationPrompt("contrato antiguo");
 assert.match(p,/No creas, bloqueas, confirmas, modificas ni cancelas reservas/);
 assert.match(p,/handoff=true/);
 assert.match(p,/No uses importes históricos/);
 assert.match(p,/contrato antiguo/);
});


test("approved welcome introduces assistant, services and the PDF without confirming reservations",()=>{
 assert.equal(CONSULTATION_WELCOME,"¡Hola! 👋 Bienvenido a Casa Huéspedes Pimentel. 🌊☀️\n\n¡Qué gusto tenerte por aquí! Soy tu asistente virtual y estaré encantado de ayudarte a planificar una estadía especial en Pimentel.\n\nPuedo ayudarte con:\n🛏️ Habitaciones, precios y recomendaciones.\n📸 Fotos y nuestra revista informativa en PDF.\n🏨 Servicios, horarios y políticas del hospedaje.\n📍 Ubicación y lugares turísticos.\n\nSi deseas consultar disponibilidad o realizar una reserva, puedo comunicarte con un asesor personal.\n\nCuéntame, ¿en qué puedo ayudarte hoy? 😊"+welcomeLinks("es"));
 assert.ok(CONSULTATION_WELCOME.length < 1000);
});

test("specific sea view request does not return the whole room catalog; season labeled as web",()=>{
 const q="Lo q deseo es la tarifa de habitación con vista al mar";
 assert.equal(referenceRateReply(q),null);
 const r=seaViewReferenceReply(q);
 assert.match(r.reply,/Familiar 2/);
 assert.match(r.reply,/terraza compartida/);
 assert.match(r.reply,/S\/ 280/);
 assert.match(r.reply,/26\/12\/2026 al 15\/03\/2027/);
 assert.match(r.reply,/web/);
 assert.match(r.reply,/tarifa base referencial es S\/ 240/);
 assert.doesNotMatch(r.reply,/Matrimonial Estándar|Familiar 1/);
 assert.match(seaViewReferenceReply("Una consulta,yo había preguntado acerca de un departamento con vista al mar").reply,/No tenemos una categoría publicada como departamento/);
 assert.equal(seaViewReferenceReply("¿Tiene piscina la habitación con vista al mar?"),null);
});
test("base pricing distinguishes published seasonal web rates; official links use the custom domain",()=>{
 const r=referenceRateReply("Precio de la matrimonial ejecutiva");
 assert.match(r.reply,/Tarifas base:/);
 assert.match(r.reply,/S\/ 140/);
 assert.match(r.reply,/S\/ 180/);
 assert.equal(officialHotelLinks("https://casa-huespedes-proy.vercel.app/habitaciones"),"https://www.casahuespedespimentel.com/habitaciones");
});

const amountFollowUp=(q,h,l)=>follow(q,h,l,rates);
const stayEstimate=(s,l)=>estimate(s,l,rates);
import {amountFollowUp as follow,stayEstimate as estimate} from "../src/modules/ai/ai.stay-estimate.js";
test("estimate uses published nights and corrects a suggested amount",()=>{
 const options=[{slug:"triple",rooms:1}];
 const content=stayEstimate({arrival:"2026-12-26",departure:"2026-12-28",options});
 assert.match(content,/2 noches × S\/ 240 = S\/ 480/);
 const history=[{author:"assistant",content}];
 assert.match(amountFollowUp("osea seria 480",history),/^Sí/);
 assert.match(amountFollowUp("¿500?",history),/= S\/ 480/);
 assert.equal(amountFollowUp("480",[]),null);
 assert.match(amountFollowUp("osea seria 480",[{author:"assistant",content:"2 noches para Triple - 3 Camas a S/ 240 por noche."}]),/= S\/ 480/);
 assert.match(stayEstimate({arrival:"2026-12-25",departure:"2026-12-27",options}),/= S\/ 430/);
 assert.doesNotMatch(stayEstimate({arrival:"2026-12-28",departure:"2026-12-26",options}),/S\//);
});

import {guestLanguage} from "../src/modules/ai/guest-language.js";
const quote=(rooms=1,lang="es")=>stayEstimate({arrival:"2026-12-26",departure:"2026-12-28",options:[{slug:"triple",rooms}]},lang);
const ask=(message,content,lang="es")=>amountFollowUp(message,[{author:"assistant",content}],lang);
test("guest checks the total again and corrects the length of the stay",()=>{
 const first=ask("osea seria 480",quote());
 assert.match(ask("¿Y si fueran 3 noches?",first),/29\/12\/2026[\s\S]*S\/ 720/);
 assert.match(ask("¿entonces 480 soles en total?",first),/^Sí/);
 assert.match(ask("¿Cuánto me saldría en total?",quote()),/S\/ 480/);
});
test("change dates across a rate boundary and retain both rooms",()=>{
 const revised=ask("Mejor del 25/12/2026 al 27/12/2026",quote(2));
 assert.match(revised,/S\/ 860/);
 assert.match(ask("¿Serían S\/ 860,00?",revised),/^Sí/);
 assert.doesNotMatch(ask("¿960?",revised),/^Sí/);
});
test("a date-specific sea view request reaches the estimate flow",()=>{
 assert.equal(seaViewReferenceReply("¿Cuánto cuesta una habitación con vista al mar por 2 noches?"),null);
});
test("web assistant history and Spanish after a language change",()=>{
 assert.equal(guestLanguage("dos noches",[{role:"user",content:"Hello"}]),"es");
 assert.match(amountFollowUp("480",[{role:"assistant",content:quote()}]),/^Sí/);
});
test("no inference from guest text, multiple options or requests to book",()=>{
 assert.equal(amountFollowUp("480",[{author:"client",content:quote()}]),null);
 assert.equal(ask("resérvala por 480",quote()),null);
 assert.equal(ask("480",quote()+"\n"+quote(2)),null);
 assert.equal(ask("¿Y si fueran 3 noches?",quote()+"\n"+quote(2)),null);
});
test("check totals in the language of the stay",()=>{
 for(const [lang,prefix] of [["en","Yes"],["pt","Sim"],["fr","Oui"]])assert.ok(ask("480?",quote(1,lang),lang).startsWith(prefix));
});

test("welcome links include the configured official checkout only with a confirmation warning",()=>{
 const url="https://express.culqi.com/pago/A863017EB2";
 for(const lang of ["es","en","pt","fr"]){
   const links=welcomeLinks(lang,url);
   assert.ok(links.includes(url));
   assert.ok(links.includes(HOTEL_WEBSITE));
   assert.ok(links.indexOf(url)<links.indexOf(HOTEL_WEBSITE));
   assert.doesNotMatch(welcomeLinks(lang,"https://example.org/pago/123"),/example\.org|Culqi/);
 }
 assert.match(welcomeLinks("es",url),/solo cuando nuestro asesor confirme la disponibilidad y el importe/);
});
