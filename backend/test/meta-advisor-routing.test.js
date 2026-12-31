import test from "node:test";
import assert from "node:assert/strict";
import {reservationChoiceOffer} from "../src/modules/ai/ai.human-assistance.js";
import {processMetaMessage, isHumanHandoffRequest} from "../src/modules/meta/meta.service.js";

test("distingue una solicitud humana de una consulta al asesor virtual",()=>{
  assert.equal(isHumanHandoffRequest("Quiero hablar con el asesor virtual para conocer precios"),false);
  assert.equal(isHumanHandoffRequest("No me contacten todavía, solo quería saber si hay un asesor personal"),false);
  assert.equal(isHumanHandoffRequest("No quiero el asesor virtual, quiero una persona"),true);
  assert.equal(isHumanHandoffRequest("Prefiero hablar con un asesor personal"),true);
});

const cases=[
  ["Ahora sí quiero hablar con recepción","guest"],
  ["Pónganme en contacto con una persona, por favor","guest"],
  ["Pónganme en contacto con una persona, mejor no",false],
  ["Necesito hablar con la administradora","guest"],
  ["¿Qué hace el asesor personal?",false],
  ["No me pongas en contacto con un asesor personal",false],
  ["¿Hablar con un asesor tiene algún costo?",false],
  ["Si quiero hablar con un asesor, ¿cómo lo solicito?",false],
  ["¿Me pasan con una persona, por favor?","guest"],
  ["Sí, quiero hablar con un asesor","guest"],
  ["No estoy interesado en hablar con recepción",false],
  ["Quiero reservar para 10 personas pero no me contacten",false],
  ["Quiero hablar con el asesor virtual para conocer precios",false],
  ["Quiero hablar con el asesor virtual para una persona",false],
  ["No me contacten todavía, solo quería saber si hay un asesor personal",false],
  ["Quiero reservar para 8 adultos por 5 noches",false],
  ["Quiero reservar para 8 adultos y un bebé",true],
  ["Quiero reservar para 7 adultos, 1 niño y 1 bebé",true],
  ["Quiero reservar del 29 de diciembre de 2026 al 5 de enero de 2027",true]
];
for(const channel of ["whatsapp","instagram","facebook"]){
  test(channel+" respeta la negativa de contacto y deriva solo los casos especiales de la muestra",async()=>{
    const prev=process.env.CHP_CONSULTATION_ONLY;
    process.env.CHP_CONSULTATION_ONLY="true";
    try{
      for (const [text,special] of cases){
        let manual=false;
        const alerts=[],sent=[];
        const result=await processMetaMessage({
          channel,externalUserId:"offline",messageId:"sample",messageType:"text",text
        },{
          reviewContact:async()=>"request",claim:async()=>({id:"synthetic-turn"}),getHandoff:async()=>manual,
          setHandoff:async(_channel,_id,active)=>{manual=active;},
          loadHistory:async()=>[{author:"assistant",content:reservationChoiceOffer()}],
          loadPolicies:async()=>({grupos_8:{review_status:"verified",config:{max_regular_guests:8,max_regular_nights:5}}}),
          notifyHumanAssistance:async(_,id)=>alerts.push(id),
          generateReply:async()=>({mode:"consultation_information",reply:"Consulta recibida."}),
          sendReply:async(_,reply)=>{sent.push(reply);return {messages:[{id:"mock"}]};},
          recordOutgoing:async(_,out)=>({...out,status:"sent"}),
          complete:async()=>{},release:async()=>{},sleep:async()=>{}
        });
        assert.equal(manual,Boolean(special),text);
        assert.deepEqual(alerts,special?["synthetic-turn"]:[],text);
        if(special==="guest")assert.equal(result.reason,"guest_request");
        else if(special){
          assert.equal(result.reason,"special_stay");
          assert.match(sent[0],/propuesta personalizada/);
          assert.doesNotMatch(sent[0],/S\/|disponibilidad/);
        }else assert.equal(result.status,"replied",text);
      }
    } finally {
      if(prev===undefined)delete process.env.CHP_CONSULTATION_ONLY;
      else process.env.CHP_CONSULTATION_ONLY=prev;
    }
  });
}

import {reviewContact} from "../src/modules/ai/ai.service.js";
import {contactWithdrawn} from "../src/modules/meta/meta.service.js";

test("la revisión semántica no recibe identificadores ni historial y rechaza salidas no válidas",async()=>{
  const input={message:"Pásame con un asesor, mejor no",externalUserId:"private",afterMenu:true};
  const answer=await reviewContact(input,async request=>{
    assert.deepEqual(JSON.parse(request.input),{message:input.message,afterMenu:true});
    assert.equal(request.store,false);
    assert.equal(request.tools,undefined);
    return {output_text:'{"kind":"decline"}'};
  });
  assert.equal(answer,"decline");
  assert.equal(await reviewContact(input,async()=>({output_text:'{"kind":"yes"}'})),"unclear");
});

for(const channel of ["whatsapp","instagram","facebook"]){
  test(channel+" exige consentimiento antes del aviso y comprueba las retiradas tardías",async t=>{
    const old=process.env.CHP_CONSULTATION_ONLY;
    process.env.CHP_CONSULTATION_ONLY="true";
    t.after(()=>{if(old==null)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=old;});
    const request="Quisiera hablar con una asesora";
    for(const [text,verdict,permitted,calls,later] of [
      ...[
        "Mejor no","No","No gracias","Olvídalo","Pensándolo bien, no hace falta",
        "Ya no deseo que me llamen","Ya me atendieron, no es necesario","Cancela el aviso",
        "No me contacten por favor","Prefiero seguir con el bot","No envíen nada",
        "Deja sin efecto mi solicitud","No hace falta que llamen","Opción 1"
      ].map(later=>[request,"request",false,1,later]),
      ["Quisiera que un asesor me escriba por este medio","timeout",false,1],
      ["¿Me puedes poner en contacto con un asesor?","decline",false,1],
      ["Pásenme con una persona. Pensándolo bien, no hace falta","request",false,0],
      ["Si escribo «quiero hablar con un asesor», ¿qué sucede?","request",false,0],
      ...[
        "Ya no, gracias","Por favor anula la solicitud","No avises a recepción","No mandes el correo",
        "Déjalo así","Ya lo resolví","Retiro mi autorización","No quiero que avisen a nadie",
        "No hace falta 😊","No envíes ninguna solicitud","Ya hablé con recepción, gracias","Sigo contigo"
      ].map(later=>[request,"request",false,1,later]),
      ...["Gracias","Mi nombre es Ana","Es para mañana","Por favor, que me llamen"]
        .map(later=>[request,"request",true,1,later]),
      ["Espera","request",false,0],
      ["¿Me pones en contacto con un asesor?","timeout",false,1],
      ["Me gustaría que me atendiera una persona","decline",false,1],
      [request,"decline",false,1],[request,"information",false,1],
      [request,"unclear",false,1],[request,"timeout",false,1],
      [request,"request",true,1],[request,"request",false,1,"Mejor no, sigo contigo"],
      ["Por favor eviten que me contacte una persona","request",false,0],
      ["Pásame con un asesor, mejor no, sigo contigo","request",false,0],
      ["Sí","request",false,0],["1","request",false,0],["2","timeout",true,0]
    ]){
      const events=[],sent=[];
      await processMetaMessage({channel,externalUserId:"sample",messageId:"synthetic",messageType:"text",text},{
        claim:async()=>({id:44}),getHandoff:async()=>false,
        loadHistory:async()=>text==="Espera" ? [{author:"client",content:request}] : [{author:"assistant",content:reservationChoiceOffer()}],
        reviewContact:async({message})=>{
          events.push("review");
          assert.equal(message,text);
          if(verdict==="timeout")throw Error("offline");
          return verdict;
        },
        contactWithdrawn:async(m,id)=>contactWithdrawn(m,id,{query:async(_,params)=>{
          assert.deepEqual(params,[channel,"sample",44]);
          return {rows:later?[{content:later}]:[]};
        }}),
        setHandoff:async()=>events.push("manual"),notifyHumanAssistance:async()=>events.push("notify"),
        generateReply:async()=>({mode:"consultation_information",reply:"Información del hospedaje."}),
        sendReply:async(_,reply)=>{sent.push(reply);return {messages:[{id:"mock"}]};},
        recordOutgoing:async(_,out)=>({...out,status:"sent"}),complete:async()=>{},release:async()=>{},sleep:async()=>{}
      });
      assert.deepEqual(events,[...(calls?["review"]:[]),...(permitted?["notify","manual"]:[])],text);
      if(text===request && ["timeout","unclear","information"].includes(verdict))assert.equal(sent[0],reservationChoiceOffer());
      if(text==="Espera")assert.deepEqual(sent,[reservationChoiceOffer()]);
      if(later)assert.equal(sent.length,Number(permitted),later);
    }
  });
}

test("un turno ambiguo, multimedia o un lote incompleto suspende el aviso anterior",async()=>{
  const check=rows=>contactWithdrawn({channel:"instagram",externalUserId:"sample"},1,
    {query:async()=>({rows})});
  const ok={content:"Gracias",message_type:"text"};
  assert.equal(await check([ok,{content:"Mi nombre es Ana"}]),false);
  for(const later of ["Un momento","No sigas con esto","Lo pensaré","Espera","Por ahora prefiero dejarlo aquí",
      "Mi nombre es Ana, no","¿Para mañana?","Para 15 personas"]){
    assert.equal(await check([ok,{content:later},ok]),true,later);
  }
  assert.equal(await check([{...ok,message_type:"audio"}]),true);
  assert.equal(await check(Array(13).fill(ok)),true);
});
