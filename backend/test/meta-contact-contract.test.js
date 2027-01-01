import test from "node:test";
import assert from "node:assert/strict";
import { pendingContact, processMetaMessage } from "../src/modules/meta/meta.service.js";
import { prepareHumanAssistanceEmail } from "../src/modules/meta/meta.human-assistance-email.js";

const ask="Quisiera hablar con una asesora";
const allowEverything=async ({fragments})=>fragments.map(x=>x==="[dato]"?"other":"channel");
const channels=["whatsapp","instagram","facebook"];

// Exercise both sides of the queue. A positive model verdict cannot
// override a local veto. Neither the DB nor the mail provider is contacted.
async function check(channel,parts,expected){
  const rows=[ask,...parts].map((content,i)=>({
    channel,content,id:i+1,original:i===0,subsequent:i>0,external_user_id:"synthetic",
    author:"client",direction:"incoming",message_type:"text",handoff_active:true
  }));
  const label=[channel,...parts].join(" / ");
  const before=await pendingContact({channel,text:ask,externalUserId:"synthetic"},1,
    {query:async()=>({rows:rows.slice(1)})},allowEverything);
  assert.equal(!!before,expected==="ready",label);
  let html;
  for(const after_enqueue of [false,true]){
    const history=rows.map(row=>({...row,after_enqueue})).reverse();
    const result=await prepareHumanAssistanceEmail(1,{query:async()=>({rows:history})},allowEverything);
    assert.equal(result.status,expected,label);
    if(expected!=="ready")assert.equal(result.email,undefined,label);
    else {
      assert.ok(result.email.html.includes(ask),label);
      if(html)assert.equal(result.email.html,html,label);
      html=result.email.html;
    }
  }
  return html;
}

for(const channel of channels){
  test(channel+" · una prohibición nunca elige el canal por sí sola",async()=>{
    for(const first of ["No me llamen","No me llames"]){
      for(const parts of [[first+" por WhatsApp"],[first,"Por WhatsApp"]]){
        await check(channel,parts,"review");
        await check(channel,[...parts,"No me contacten"],"cancelled");
      }
      for(const parts of [[first+", solo escríbanme por WhatsApp"],[first,"Solo por WhatsApp"]]){
        const html=await check(channel,parts,"ready");
        assert.match(html,/Cambio de canal solicitado/);
      }
    }
  });

  test(channel+" · nombres equivalentes y pausas en cualquier capitalización",async()=>{
    for(const prefix of ["Soy","Me llamo","Mi nombre es"]){
      for(const name of ["Ana María","José Pérez","María del Carmen"]){
        const text=prefix+" "+name;
        for(const value of [text,text.toLowerCase(),text.toUpperCase()]){
          assert.ok((await check(channel,[value],"ready")).includes(value));
        }
      }
      for(const phrase of ["luego","después","denme tiempo","tengo dudas"]){
        for(const value of [phrase,phrase.toUpperCase()])await check(channel,[prefix+" Ana "+value],"review");
      }
    }
  });

  test(channel+" · el horario de contacto nunca reemplaza la llegada",async()=>{
    for(const prefix of ["","Llámame ","Me pueden llamar ","Escríbeme "]){
      for(const time of ["por la mañana","a las 8 de la mañana","por la tarde","en la noche"]){
        const item=prefix+time;
        const html=await check(channel,[item],"ready");
        assert.doesNotMatch(html,/Estadía mencionada/);
        assert.ok(html.includes("Horario de contacto indicado:</b> "+item));
        for(const parts of [["Llegamos hoy",item],[item,"Llegamos hoy"]]){
          const combined=await check(channel,parts,"ready");
          assert.match(combined,/Estadía mencionada: hoy/);
          assert.doesNotMatch(combined,/Estadía mencionada: mañana/);
        }
      }
    }
    const arrival=await check(channel,["Llegamos mañana"],"ready");
    assert.match(arrival,/Estadía mencionada: mañana/);
    assert.doesNotMatch(arrival,/Horario de contacto indicado/);
  });

  test(channel+" · conflictos y retiradas prevalecen en cualquier orden",async()=>{
    for(const pair of [["Por la mañana","Por la tarde"],["En la noche","Por la mañana"],
      ["A las 8 de la mañana","Por la tarde"],["Por teléfono","Por favor que me escriban"],
      ["Por WhatsApp","Por favor que me llamen"],["El lunes","El martes"]]){
      for(const parts of [pair,[...pair].reverse()]){
        await check(channel,parts,"review");
        for(const i of [0,1,2]){
          const stopped=parts.slice();
          stopped.splice(i,0,"No me contacten");
          await check(channel,stopped,"cancelled");
        }
      }
    }
    await check(channel,["A las 5 pm","A las 17"],"ready");
    await check(channel,["Por la mañana","A las 8 de la mañana"],"ready");
  });
}

test("se pide aclaración sin abrir contacto ante una restricción ambigua",async t=>{
  const old=process.env.CHP_CONSULTATION_ONLY;
  process.env.CHP_CONSULTATION_ONLY="true";
  t.after(()=>{if(old==null)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=old;});
  for(const channel of channels)for(const parts of [["No me llamen por WhatsApp"],["No me llamen","Por WhatsApp"]]){
    const replies=[],alerts=[];
    await processMetaMessage({channel,externalUserId:"synthetic",messageId:"3",messageType:"text",text:parts.at(-1)},{
      claim:async()=>({id:3}),getHandoff:async()=>false,
      loadHistory:async()=>[ask,...parts.slice(0,-1)].map(content=>({author:"client",content})),
      reviewContact:async()=>"request",notifyHumanAssistance:async()=>alerts.push(true),
      setHandoff:async()=>alerts.push(true),sendReply:async(_,reply)=>{replies.push(reply);return {messages:[{id:"mock"}]}},
      recordOutgoing:async(_,out)=>({...out,status:"sent"}),complete:async()=>{},release:async()=>{},sleep:async()=>{}
    });
    assert.deepEqual(alerts,[]);
    assert.equal(replies.length,1);
    assert.match(replies[0],/no solicitaré una llamada/);
  }
});
