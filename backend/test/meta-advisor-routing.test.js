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
          claim:async()=>({id:901}),getHandoff:async()=>manual,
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
        assert.deepEqual(alerts,special?[901]:[],text);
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
