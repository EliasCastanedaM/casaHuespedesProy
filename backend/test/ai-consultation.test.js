import test from "node:test";
import assert from "node:assert/strict";
import {CONSULTATION_WELCOME,consultationEnabled,REFERENCE_RATES,referenceRateReply,directManualIntent,manualConsultation,consultationPrompt} from "../src/modules/ai/ai.consultation.js";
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
 assert.equal(CONSULTATION_WELCOME,"¡Hola! 👋 Bienvenido(a) a Casa Huéspedes Pimentel. 🌊☀️\n\nSoy tu asistente virtual y estoy aquí para ayudarte a planificar una estancia agradable con nosotros.\n\nPuedo brindarte información sobre:\n\n🛏️ Habitaciones y tarifas.\n📅 Consultas de disponibilidad.\n🏨 Servicios y comodidades.\n📍 Ubicación y cómo llegar.\n📋 Horarios y políticas del hospedaje.\n🌴 Lugares turísticos y actividades en Pimentel.\n\n📖 También te comparto nuestra revista informativa en PDF, donde podrás conocer nuestro hospedaje, explorar fotografías de nuestras instalaciones y descubrir todo lo que tenemos para ofrecerte.\n\n¿En qué puedo ayudarte hoy? 😊");
 assert.ok(CONSULTATION_WELCOME.length < 1000);
});
