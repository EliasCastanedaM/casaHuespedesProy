// Synthetic hotel interactions. No database, live guest, model, or email provider.
import test from "node:test";
import assert from "node:assert/strict";
import {processMetaMessage} from "../src/modules/meta/meta.service.js";
import {generateConsultationReply} from "../src/modules/ai/ai.service.js";
import {describeParty,planParty} from "../src/modules/ai/ai.party.js";
import {withAssistantEmoji} from "../src/modules/ai/ai.presentation.js";
import {catalogRates,REFERENCE_RATES} from "../src/modules/ai/ai.consultation.js";
import {stayEstimate} from "../src/modules/ai/ai.stay-estimate.js";
import {explicitExcess} from "../src/modules/ai/ai.special-stay.js";

const policies={grupos_8:{review_status:"verified",config:{max_regular_guests:8,max_regular_nights:5}}};
const sample=[
  ["triple",3,210,"3 camas de 1½ plazas"],
  ["familiar",5,250,"2 camas de 2 plazas + 3 camas de 1½ plazas"]
];
const catalog=sample.map(([slug,capacity,price_per_night,bed_description])=>({
  slug,capacity,price_per_night,bed_description,active_quantity:1,
  name:REFERENCE_RATES.find(r=>r.slug===slug).name,occupancy_rates:{3:210}
}));
const stay={arrival:"2026-12-31",departure:"2027-01-02",adults:3,ages:[]};
const now=new Date("2026-12-28T18:00:00Z");
const assistant=content=>({author:"assistant",content:withAssistantEmoji(content)});
const client=content=>({author:"client",content});
const offline=async()=>{throw Error("unexpected model call");};
const turn=(message,history,config=policies,respond=offline)=>generateConsultationReply({
  channel:"whatsapp",externalUserId:"offline",message,history,now
},{loadCatalog:async()=>catalog,loadPolicies:async()=>config,loadServices:async()=>[],respond});
const cases=[
 ["Quiero hablar con el asesor virtual para conocer precios","auto"],
 ["No me contacten todavía, solo quería saber si hay un asesor personal","auto"],
 ["No quiero reservar, solo quiero saber si hay un asesor personal","auto"],
 ["¿Hay un asesor personal disponible mañana? Solo consulto","auto"],
 ["¿Cuál es el horario de atención de un asesor personal?","auto"],
 ["¿Es obligatorio hablar con un asesor para reservar?","auto"],
 ["No deseo que me escriban, solo pregunto por el horario del asesor personal","auto"],
 ["Quiero reservar para una persona","auto"],
 ["Quiero hablar con una persona","guest"],
 ["Mejor con una persona","guest"],
 ["Me puedes pasar con alguien de recepción por favor","guest"],
 ["¿Me comunicas con una persona, por favor?","guest"],
 ["¿Me puedes pasar con un asesor?","guest"],
 ["Quiero hablar con un asesor, por favor","guest"],
 ["Quiero reservar para 8 adultos y un bebé","special"],
 ["Quiero reservar del 29 de diciembre de 2026 al 5 de enero de 2027","special"],
 ["Quiero reservar para 7 adultos, un niño y un bebé","special"],
 ["Quiero reservar para 8 adultos por 5 noches","auto"],
 ["Quiero reservar para 9 personas","special"],
 ["Quiero reservar para 9 personas, perdón, somos 4","auto"],
 ["Quiero reservar, somos 8 personas en total, 7 adultos y un niño","auto"],
 ["Quiero reservar para 8 personas y un bebé adicional","special"],
 ["Quiero reservar para 6 adultos y tres menores","special"],
 ["Quiero reservar para mi familia de 9","special"],
 ["Quiero reservar por una semana completa (7 noches)","special"],
 ["Quiero reservar por una semana, de lunes a lunes","special"],
 ["Quiero reservar del 29/12 al 05/01","special"],
 ["Quiero reservar del 29 dic al 5 ene","special"],
 ["Quiero reservar para 9 personas y necesito un taxi","special"],
 ["Quiero reservar para 9 personas y hablar con un asesor","special"],
 ["Quiero reservar para 2 adultos, 1 niño de 9 años y un bebé","auto"],
 ["Quiero reservar para 3 personas del 31 al 1","auto"]
];

for (const channel of ["whatsapp","instagram","facebook"]) {
  test(channel+" · 32 decisiones de atención con avisos simulados",async t=>{
    const old=process.env.CHP_CONSULTATION_ONLY;
    process.env.CHP_CONSULTATION_ONLY="true";
    t.after(()=>{if(old==null)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=old;});
    for(const [text,expected] of cases){
      let manual=false,alerts=0;
      const sent=[];
      const result=await processMetaMessage({channel,externalUserId:"offline",messageId:"example",messageType:"text",text},{
        claim:async()=>({id:1}),getHandoff:async()=>manual,setHandoff:async(_c,_u,value)=>{manual=value;},
        loadHistory:async()=>[],loadPolicies:async()=>policies,notifyHumanAssistance:async()=>alerts++,
        generateReply:async()=>({mode:"consultation_information",reply:"Información del hotel."}),
        sendReply:async(_,reply)=>{sent.push(reply);return {messages:[{id:"mock"}]};},
        recordOutgoing:async(_,out)=>({...out,status:"sent"}),complete:async()=>{},release:async()=>{},sleep:async()=>{}
      });
      assert.equal(alerts,expected==="auto"?0:1,text);
      assert.equal(manual,expected!=="auto",text);
      assert.equal(result.reason==="special_stay",expected==="special",text);
      if(expected==="special"){
        assert.match(sent[0],/nombre.*contacto.*noches.*adultos.*menores/);
        assert.doesNotMatch(sent[0],/S\/|disponibilidad|rechaz/i);
      }
    }
  });
}

test("los cambios de grupo y duración son independientes y no afectan fechas o taxis aislados",()=>{
  const limits={maxGuests:8,maxNights:5};
  for(const [msg,expected] of [
    ["Somos 9 personas, ahora somos 4",false],["Somos 3, perdón, somos 9",true],
    ["Somos 9 personas por 7 noches, perdón, somos 4",true],
    ["Para 9 personas por 6 noches, corrijo, 2 noches",true],
    ["Somos 8 personas, incluido un bebé",false],["Un taxi para 9 personas",false],
    ["Quiero reservar por 2 noches dentro de una semana",false],
    ["Del 29/12 al 03/01",false],["del 31/02 al 10/03",false],
    ["Quiero reservar para 9 personas y hablar con un asesor",true]
  ]){
    assert.equal(explicitExcess(msg,limits),expected,msg);
    assert.equal(explicitExcess(msg,{}),false);
  }
});

test("se descarta texto de confirmación, cupo o precios inventados y se conserva el cálculo",async()=>{
  for(const reply of ["Tu reserva está confirmada y hay disponibilidad.","Ya reservé la habitación y hay disponibilidad.",
    "Tarifa final garantizada S/ 1","S/. 999","Your booking is confirmed","Votre réservation est confirmée",
    "Seu quarto está disponível","Ya te separé la habitación"]){
    for (const facts of [null,{...stay,requested:["triple"],roomCount:1}]){
      const result=await turn("¿Cuánto saldría para mi grupo en esas fechas?",[client("Hola")],policies,
        async(_,meta)=>({output_text:meta.operation==="scope_classifier"?"HOTEL":
          JSON.stringify({reply,stay:facts,handoff:false})}));
      assert.ok(!result.reply.includes(reply),reply);
      if(facts)assert.match(result.reply,/S\/ 480/);
      else assert.doesNotMatch(result.reply,/S\//);
    }
  }
});

test("cambiar las noches conserva la opción elegida, respeta límites y descarta textos manipulados",async()=>{
  const previous=assistant(describeParty(planParty(stay,catalog,policies)));
  const request="¿Y una noche más?";
  const ask=await turn(request,[previous]);
  assert.match(ask.reply,/1 o 2/);
  assert.doesNotMatch(ask.reply,/S\//);
  const history=[previous,client(request),assistant(ask.reply)];
  for(const [choice,total] of [["1",720],["la segunda",840]]){
    const recalculated=await turn(choice,history);
    assert.match(recalculated.reply,/03\/01\/2027/);
    assert.ok(recalculated.reply.includes("S/ "+total));
    assert.equal(recalculated.deterministic,true);
  }
  assert.equal((await turn("¿Y cuatro noches más?",[previous])).mode,"special_stay");
  assert.doesNotMatch((await turn(request,[assistant(previous.content.replace("480","12"))])).reply,/S\//);
  const rooms=assistant(stayEstimate({...stay,options:catalog.map(({slug})=>({slug,rooms:1}))},"es",catalogRates(catalog)));
  assert.match((await turn(request,[rooms])).reply,/adultos/);
  const choose=await turn(request,[rooms],{});
  assert.match(choose.reply,/1 o 2/);
  assert.match((await turn("2",[rooms,client(request),assistant(choose.reply)],{})).reply,/S\/ 840/);
});
