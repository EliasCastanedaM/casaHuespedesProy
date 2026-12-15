import test from "node:test";
import assert from "node:assert/strict";
import {pilotEnabled,pilotCommercialReply} from "../src/modules/ai/ai.whatsapp-commercial-pilot.js";
const config={CHP_WHATSAPP_COMMERCIAL_PILOT:"true",WHATSAPP_PHONE_NUMBER_ID:"1553157227877071",CHP_WHATSAPP_PILOT_RECIPIENT:"51900000000"};
test("pilot isolated to explicitly enabled WhatsApp test recipient",()=>{
 const input={channel:"whatsapp",externalUserId:"51900000000"};
 assert.equal(pilotEnabled(input,config),true);
 assert.equal(pilotEnabled({...input,channel:"instagram"},config),false);
 assert.equal(pilotEnabled({...input,externalUserId:"51900000001"},config),false);
 assert.equal(pilotEnabled(input,{...config,WHATSAPP_PHONE_NUMBER_ID:"123"}),false);
 assert.equal(pilotEnabled(input,{...config,CHP_WHATSAPP_COMMERCIAL_PILOT:"false"}),false);
});
test("direct nightly prices without reservation",()=>{
 const r=pilotCommercialReply("Hola, quisiera saber los precios por noche de todas las habitaciones, sin hacer una reserva.");
 for(const amount of [120,140,160,190,240]) assert.match(r.reply,new RegExp("S/ "+amount));
 assert.equal(r.mode,"pilot_commercial_information");
});
for(const [q,name,price] of [
 ["Somos dos adultos y un niño de 5 años. ¿Qué habitación nos corresponde y cuánto cuesta una noche?","Doble",160],
 ["Somos tres adultos y un niño de 6 años. ¿Podemos alojarnos en la triple y cuál es su precio por noche?","Triple",190],
 ["Somos cuatro adultos y dos niños de 4 y 7 años. ¿Qué habitación nos recomiendas y cuánto cuesta por noche?","Familiar",240]
]){
 test("recommendation "+name,()=>{
  const r=pilotCommercialReply(q); assert.match(r.reply,new RegExp(name));assert.match(r.reply,new RegExp("S/ "+price));assert.match(r.reply,/administrador confirma/);
 });
}
test("comparison stays on rooms and avoids unverified sizes",()=>{
 const r=pilotCommercialReply("¿Cuál es la diferencia entre la matrimonial estándar y la ejecutiva? Solo dime las diferencias y los precios.");
 assert.match(r.reply,/S\/ 120/);assert.match(r.reply,/S\/ 140/);assert.match(r.reply,/metraje confirmada/);assert.doesNotMatch(r.reply,/lista de servicios/);
});
test("discount is transferred instead of payment details",()=>{
 const r=pilotCommercialReply("¿Me pueden hacer una rebaja? ¿Cómo contacto con el administrador?");
 assert.equal(r.mode,"human_review_required");assert.match(r.reply,/administrador/);assert.doesNotMatch(r.reply,/Yape|BCP/);
});
test("age boundary and unknown ages never promise eligibility",()=>{
 for(const q of ["Somos dos adultos y un niño de 8 años. ¿Qué habitación nos corresponde?","Somos dos adultos y un niño. ¿Qué habitación nos corresponde?"]) assert.match(pilotCommercialReply(q).reply,/edades/);
});
test("availability, payments and unrelated questions retain existing flow",()=>{
 for(const q of ["¿Hay una doble disponible mañana?","¿Cómo hago el pago de mi reserva?","Necesito precios de vuelos","¿Qué servicios ofrecen?"])assert.equal(pilotCommercialReply(q),null);
});
test("explicit booking requests are passed to administrator",()=>{
 assert.equal(pilotCommercialReply("Quiero reservar una habitación").mode,"human_review_required");
});
