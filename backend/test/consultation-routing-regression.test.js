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
 ["No hace falta que me llame un asesor, gracias", "auto"],
 ["Quería hablar con un asesor, pero ya no, gracias", "auto"],
 ["¿Es posible reservar sin que me llame un asesor?", "auto"],
 ["Por favor eviten que me contacte una persona", "auto"],
 ["¿Cómo se pide hablar con recepción?", "auto"],
 ["¿Puedo saber cuánto tardan en pasarme con un asesor?", "auto"],
 ["No autorizo que me contacten de recepción", "auto"],
 ["Pásame con un asesor, mejor no, sigo contigo", "auto"],
 ["Quiero comunicarme con la encargada", "guest"],
 ["¿Podrían ponerme en contacto con recepción?", "guest"],
 ["Llámeme por favor, quiero hablar con un asesor", "guest"],
 ["Que alguien de recepción me escriba por favor", "guest"],
 ["Me pueden derivar con una asesora por favor", "guest"],
 ["Quisiera conversar con la dueña", "guest"],
 ["¿Me contactan con el encargado?", "guest"],
 ["Por favor, necesito atención personalizada", "guest"],
 ["Quiero reservar para cuatro parejas", "auto"],
 ["Quiero reservar para dos parejas y cuatro niños", "auto"],
 ["Quiero reservar para 10 personas, al final seremos 8", "auto"],
 ["Quiero reservar para 10 personas, cambio de planes, solo 5", "auto"],
 ["Quiero reservar por cinco noches para siete personas", "auto"],
 ["Quiero reservar para 8 en total, entre ellos dos bebés", "auto"],
 ["Quiero reservar para 8 adultos y dos perros", "auto"],
 ["Quiero reservar para 9 huéspedes, en realidad viajamos 7", "auto"],
 ["Quiero reservar para tres parejas y tres niños", "special"],
 ["Quiero reservar para 2 adultos y 4 parejas", "special"],
 ["Quiero reservar para 8 adultos más mi hija", "special"],
 ["Quiero reservar para ocho adultos y una bebé de meses", "special"],
 ["Quiero reservar para 5 adultos con cuatro menores", "special"],
 ["Quiero reservar para 7 personas y otras dos personas más", "special"],
 ["Quiero reservar para dos personas durante 6 noches", "special"],
 ["Quiero reservar para 2, ahora seremos 10 personas", "special"],

 ["No me transfieras con un asesor, gracias", "auto"],
 ["Por ahora no quisiera hablar con recepción", "auto"],
 ["¿Hablar con un asesor tiene algún costo?", "auto"],
 ["¿Puedo seguir aquí sin hablar con un asesor?", "auto"],
 ["Me explicas cómo funciona la atención humana", "auto"],
 ["No quiero que me llamen, solo necesito las tarifas", "auto"],
 ["¿En qué horario responde el asesor personal?", "auto"],
 ["No me pongas en contacto con un asesor personal", "auto"],
 ["Quiero hablar con alguien de recepción ahora", "guest"],
 ["Que me llame un asesor, por favor", "guest"],
 ["¿Me pasan con una persona, por favor?", "guest"],
 ["Me gustaría que me atienda alguien de recepción", "guest"],
 ["Derívenme a recepción por favor", "guest"],
 ["Quisiera que me escriba un asesor", "guest"],
 ["¿Puedo hablar con el encargado del hotel?", "guest"],
 ["Necesito que me atienda una persona", "guest"],
 ["Quiero reservar para 5 adultos y 3 menores", "auto"],
 ["Quiero reservar para 10 personas, mejor dicho somos 7", "auto"],
 ["Quiero reservar para 8, incluyendo a mi bebé", "auto"],
 ["Quiero reservar por siete noches, perdón, por cuatro noches", "auto"],
 ["Quiero reservar para 2 personas del 31 de diciembre al 5 de enero", "auto"],
 ["Quiero reservar para 9 personas, al final iremos 6", "auto"],
 ["Quiero reservar para tres parejas y dos niños", "auto"],
 ["Quiero reservar para 8 personas y una mascota", "auto"],
 ["Quiero reservar para 4 parejas y un niño", "special"],
 ["Quiero reservar para 7 adultos, mi hija y mi bebé", "special"],
 ["Quiero reservar para tres familias de tres personas cada una", "special"],
 ["Quiero reservar para 8 mayores y un menor", "special"],
 ["Quiero reservar del 31 de diciembre al 6 de enero", "special"],
 ["Quiero reservar para 6 adultos y 3 niños", "special"],
 ["Quiero reservar por una semana para dos", "special"],
 ["Quiero reservar para 7, corrijo, al final iremos 9", "special"],

 ["¿Cuánto tarda en responder un asesor personal?", "auto"],
 ["¿Es gratis hablar con un asesor?", "auto"],
 ["Solo quiero información, no me pasen con ningún asesor personal", "auto"],
 ["¿A qué hora atiende recepción?", "auto"],
 ["Quiero una habitación para una persona", "auto"],
 ["No me gustaría hablar con un asesor, prefiero seguir contigo", "auto"],
 ["Si necesito hablar con un asesor, ¿cómo lo solicito?", "auto"],
 ["No quiero que me contacten por ahora", "auto"],
 ["Que me atienda una persona por favor", "guest"],
 ["¿Podría atenderme un asesor humano?", "guest"],
 ["¿Me podrías comunicar con recepción, por favor?", "guest"],
 ["Quisiera que me contacten de recepción", "guest"],
 ["¿Puedes transferirme con un asesor por favor?", "guest"],
 ["Quiero que me atienda una persona real", "guest"],
 ["Deseo hablar directamente con el administrador", "guest"],
 ["Por favor, pásenme con un asesor", "guest"],
 ["Quiero reservar para 2 personas por 3 noches", "auto"],
 ["Quiero reservar para 7 adultos y un menor", "auto"],
 ["Quiero reservar para 9 personas, al final solo vamos 5", "auto"],
 ["Quiero reservar del 30 dic al 2 ene", "auto"],
 ["Quiero reservar para 8 personas, de las cuales 2 son niños", "auto"],
 ["Quiero reservar para 9 adultos, en realidad somos 8 personas", "auto"],
 ["Quiero reservar, no somos 10, somos 3 personas", "auto"],
 ["Quiero reservar para 4 noches, llego dentro de una semana", "auto"],
 ["Quiero reservar para 5 adultos y 4 niños", "special"],
 ["Quiero reservar para dos familias de 5 personas cada una", "special"],
 ["Quiero reservar para 8 adultos y mi bebé", "special"],
 ["Quiero reservar del 28 de enero al 4 de febrero de 2027", "special"],
 ["Quiero reservar del 2 al 9 de febrero", "special"],
 ["Quiero reservar para 4 adultos, corrijo, vamos a ser 10", "special"],
 ["Quiero reservar por seis noches para dos personas", "special"],
 ["Quiero reservar para 9 personas y me gustaría recibir fotos", "special"],

 ["¿Qué significa la opción hablar con un asesor?", "auto"],
 ["No hace falta, ya hablé con recepción", "auto"],
 ["Pásenme con una persona. Pensándolo bien, no hace falta", "auto"],
 ["¿En qué momento conviene pedir un asesor?", "auto"],
 ["Quiero un asesor pero no me contacten todavía", "auto"],
 ["Si escribo «quiero hablar con un asesor», ¿qué sucede?", "auto"],
 ["No quiero hablar con el bot ni con un asesor", "auto"],
 ["Mejor sigo aquí. No envíen nada a recepción", "auto"],
 ["Por favor comunícame con alguien del hotel", "guest"],
 ["Quisiera que recepción me contacte hoy", "guest"],
 ["¿Pueden pasarme con la persona encargada?", "guest"],
 ["Quisiera que un asesor me escriba por este medio", "guest"],
 ["Quiero hablar con alguien, ya no quiero el bot", "guest"],
 ["En un inicio dije que no, pero ahora sí pásame con recepción", "guest"],
 ["Prefiero atención humana, gracias", "guest"],
 ["¿Me puedes poner en contacto con un asesor?", "guest"],
 ["Quiero reservar para dos familias de cuatro personas cada una", "auto"],
 ["Quiero reservar para 9, perdón, 8 personas en total", "auto"],
 ["Quiero reservar del 31 de diciembre al 5 de enero para tres", "auto"],
 ["Quiero reservar para cinco adultos y tres niños de 10 años", "auto"],
 ["Quiero reservar para 10 personas, se bajaron 2, somos 8", "auto"],
 ["Quiero reservar para 9 personas, pero solo vendremos 7", "auto"],
 ["Quiero reservar para 8 personas en tres habitaciones", "auto"],
 ["Quiero reservar por 6 noches, cambio de planes, solo 5 noches", "auto"],
 ["Quiero reservar para 8 personas más un adulto", "special"],
 ["Quiero reservar para dos familias de 4 personas y un bebé adicional", "special"],
 ["Quiero reservar para 6 adultos, dos niños y mi hija", "special"],
 ["Quiero reservar del 31 de diciembre al 7 de enero para dos", "special"],
 ["Quiero reservar para dos parejas y cinco menores", "special"],
 ["Quiero reservar para siete personas y dos bebés más", "special"],
 ["Quiero reservar para 5 personas, pero llegaremos 10 en total", "special"],
 ["Quiero reservar para 3 matrimonios y 3 niños", "special"],
 ["No me pases con recepción", "auto"],
 ["¿Qué pasa si elijo hablar con recepción?", "auto"],
 ["¿Si pongo «pásame con un asesor» se genera un aviso?", "auto"],
 ["Quiero un asesor, anula la solicitud", "auto"],
 ["Quiero un asesor, no avises a nadie", "auto"],
 ["Quiero un asesor, retiro mi autorización", "auto"],
 ["Que me llame recepción", "guest"],
 ["Me gustaría que me atendiera una persona", "guest"],
 ["¿Me pueden comunicar con alguien de recepción?", "guest"],
 ["¿Me pones en contacto con un asesor?", "guest"],
 ["Deseo que un asesor me llame", "guest"],
 ["Pásame con recepción por favor", "guest"],
 ["Quiero reservar somos 9 personas, ahora solo somos 8", "auto"],
 ["Quiero reservar somos 9 personas, se bajó uno, somos 8", "auto"],
 ["Quiero reservar somos dos familias de 4 personas cada una", "auto"],
 ["Quiero reservar somos 8 personas, entre ellas 2 bebés", "auto"],
 ["Quiero reservar para 9 personas, corrijo, 8 en total", "auto"],
 ["Quiero reservar para 6 noches, perdón, serán 5 noches", "auto"],
 ["Quiero reservar para dos familias de cinco personas en total", "auto"],
 ["Quiero reservar para 9 personas, pero solo vendremos 7 por 3 noches", "auto"],
 ["Quiero reservar somos 4 parejas y un bebé", "special"],
 ["Quiero reservar somos 7 adultos y dos bebés", "special"],
 ["Quiero reservar para 8 personas y una adulta adicional", "special"],
 ["Quiero reservar para 4 adultos y 5 niños menores de 10 años", "special"],
 ["Quiero reservar para 3 familias de 3 personas", "special"],
 ["Quiero reservar para 2 adultos y 7 menores", "special"],
 ["Quiero reservar para 5 personas, al final seremos 10 en total", "special"],
 ["Quiero reservar para 9 personas, pero llegaremos 4 primero", "special"],
 ["Quiero reservar para 8 personas y se suma un niño", "special"],
 ["Quiero reservar para 4 parejas más una niña", "special"],
 ["Quiero reservar para 7 noches, perdón, somos 2 adultos", "special"],
 ["Quiero reservar para 5 noches y una noche adicional", "special"],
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
  test(channel+" · "+cases.length+" decisiones de atención con avisos simulados",async t=>{
    const old=process.env.CHP_CONSULTATION_ONLY;
    process.env.CHP_CONSULTATION_ONLY="true";
    t.after(()=>{if(old==null)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=old;});
    for(const [text,expected] of cases){
      let manual=false,alerts=0;
      const sent=[];
      const result=await processMetaMessage({channel,externalUserId:"offline",messageId:"example",messageType:"text",text},{
        reviewContact:async()=>"request",claim:async()=>({id:1}),getHandoff:async()=>manual,setHandoff:async(_c,_u,value)=>{manual=value;},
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
    ["Somos dos familias de 8 personas en total",false],
    ["Puedo pagar S/ 350 en total para dos personas",false],
    ["Somos 8 personas más un adulto por 2 noches",true],
    ["Somos 10 personas por 6 noches, se bajaron 2, somos 8",true],
    ["Para 9 personas, pero llegaremos 5 primero",true],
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

test("una consulta de categoría nunca reproduce texto libre, incluso sin palabras de reserva",async()=>{
  for(const reply of ["Sí, hay espacio para ustedes en esas fechas.","Les guardé la triple para mañana.",
    "Quedan dos dobles libres para el sábado.","Listo, ya tienen habitación para el 31.",
    "Everything is set for your arrival.", "Ya está todo a tu nombre", "XYZ libre", undefined]){
    const result=await turn("¿Me cuentas un poco más sobre la habitación triple?",[client("Hola")],policies,
      async(req,meta)=>{
        if(meta.operation==="scope_classifier")return {output_text:"HOTEL"};
        assert.equal(req.text.format.schema.properties.reply,undefined);
        return {output_text:JSON.stringify({reply,stay:null,handoff:false})};
      });
    assert.equal(result.reply,"Triple - 3 Camas · 3 camas de 1½ plazas · 3 personas");
  }
});

test("al ampliar noches conserva mascotas y admite el nombre y el ordinal de la alternativa",async()=>{
  const config={...policies,mascotas:{review_status:"verified",config:{amount_pen:20,charge_frequency:"pet_per_night"}}};
  const previous=assistant(describeParty(planParty({...stay,pets:2},catalog,config)));
  const request="¿Y una noche más?";
  const ask=await turn(request,[previous],config);
  assert.match(ask.reply,/1 o 2/);
  const history=[previous,client(request),assistant(ask.reply)];
  for(const choice of ["la triple","la primera opción","1"]){
    const next=await turn(choice,history,config);
    assert.match(next.reply,/S\/ 840/);
    // Only persisted output is available on the next worker.
    const persisted=[assistant(next.reply)];
    const more=await turn("¿Y otra noche más?",persisted,config);
    assert.match(more.reply,/S\/ 1120/);
    assert.match(more.reply,/04\/01\/2027/);
    assert.equal((await turn("Suma dos noches",[assistant(more.reply)],config)).mode,"special_stay");
    assert.doesNotMatch((await turn("¿Y otra noche más?",[assistant(next.reply.replace("840","999"))],config)).reply,/S\//);
    assert.match(next.reply,/Mascotas .*× 2 · 3 × S\/ 40/);
  }
  const changed={...config,mascotas:{...config.mascotas,config:{amount_pen:40,charge_frequency:"pet_per_night"}}};
  assert.doesNotMatch((await turn("1",history,changed)).reply,/S\//);
});

test("ofrece atención humana sin afirmar disponibilidad ni contactar a recepción",async t=>{
  const old=process.env.CHP_CONSULTATION_ONLY;
  process.env.CHP_CONSULTATION_ONLY="true";
  t.after(()=>{if(old==null)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=old;});
  for(const channel of ["whatsapp","instagram","facebook"]){
    for(const text of ["¿Tienen una habitación matrimonial disponible para mañana?",
      "¿Hay espacio para el sábado?","¿Me guardas la triple?","¿Quedan dos dobles libres?"]){
      const sent=[];
      let alerts=0;
      await processMetaMessage({channel,externalUserId:"offline",messageId:"example",messageType:"text",text},{
        claim:async()=>({id:1}),getHandoff:async()=>false,setHandoff:offline,
        loadHistory:async()=>[],loadPolicies:async()=>policies,notifyHumanAssistance:async()=>alerts++,
        generateReply:offline,sendReply:async(_,reply)=>{sent.push(reply);return {messages:[{id:"mock"}]};},
        recordOutgoing:async(_,out)=>({...out,status:"sent"}),complete:async()=>{},release:async()=>{},sleep:async()=>{}
      });
      assert.equal(alerts,0,text);
      assert.equal(sent.length,1,text);
      assert.match(sent[0],/Solo recepción puede verificar/);
      assert.match(sent[0],/1. Seguir con el asistente virtual/);
      assert.match(sent[0],/2. Hablar con un asesor personal/);
    }
  }
});

test("la inferencia semántica solo ofrece opciones y nunca concede permiso",async()=>{
  const result=await turn("¿Podrían orientarme sobre el hospedaje?",[client("Hola")],policies,
    async(req,meta)=>{
      if(meta.operation==="scope_classifier")return {output_text:"HOTEL"};
      assert.ok(req.text.format.schema.required.includes("contactIntent"));
      return {output_text:JSON.stringify({contactIntent:"request",stay:null,handoff:true})};
    });
  assert.equal(result.mode,"consultation_information");
  assert.match(result.reply,/2. Hablar con un asesor personal/);
});

test("los límites configurables se aplican al total vigente, no a las llegadas parciales",()=>{
  for(const n of [2,5,8,11,15]){
    const limits={maxGuests:n,maxNights:n};
    for(const [text,expected] of [
      [`${n} personas, se suman dos niños`,true],
      [`Somos ${n} en total y se suma un niño`,true],
      [`Para ${n+1} personas, corrijo ${n} en total por 2 noches`,false],
      [`Para ${n+1} personas, pero llegaremos 2 primero`,true],
      [`Para ${n} noches más una noche`,true],
      [`Para ${n-1} noches y 1 noche adicional`,false],
      [`Para ${n+1} personas por 7 noches, corrijo ${n} personas, perdón 2 noches`,false],
      [`Para ${n} personas por ${n+1} noches, ahora somos 2`,true]
    ]){
      assert.equal(explicitExcess(text,limits),expected,text);
      assert.equal(explicitExcess(text,{}),false,text);
    }
  }
});
