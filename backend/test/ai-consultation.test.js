import test from "node:test";
import assert from "node:assert/strict";
import {CONSULTATION_WELCOME,consultationEnabled,REFERENCE_RATES,referenceRateReply,seaViewReferenceReply,officialHotelLinks,directManualIntent,manualConsultation,consultationPrompt} from "../src/modules/ai/ai.consultation.js";
test("consultation mode explicitly enabled and all six rates authoritative",()=>{
 assert.equal(consultationEnabled({}),false);
 assert.equal(consultationEnabled({CHP_CONSULTATION_ONLY:"true"}),true);
 assert.deepEqual(REFERENCE_RATES.map(r=>r.night),[120,140,160,190,240,240]);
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
 assert.equal(CONSULTATION_WELCOME,"¡Hola! 👋 Bienvenido(a) a Casa Huéspedes Pimentel. 🌊☀️\n\nSoy tu asistente virtual y estoy aquí para ayudarte a planificar una estancia agradable con nosotros.\n\nPuedo brindarte información sobre:\n\n🛏️ Habitaciones y tarifas.\n📅 Consultas de disponibilidad.\n🏨 Servicios y comodidades.\n📍 Ubicación y cómo llegar.\n📋 Horarios y políticas del hospedaje.\n🌴 Lugares turísticos y actividades en Pimentel.\n\n📖 Si deseas más información, puedes pedirme nuestra revista informativa en PDF para conocer el hospedaje y sus instalaciones.\n\n¿En qué puedo ayudarte hoy? 😊");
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

import {amountFollowUp,stayEstimate} from "../src/modules/ai/ai.stay-estimate.js";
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
