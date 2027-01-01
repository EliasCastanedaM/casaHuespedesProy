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

import { inspectPendingContact } from "../src/modules/meta/meta.service.js";
import { enqueueHumanAssistanceEmail } from "../src/modules/meta/meta.human-assistance-email.js";

const names=["Soy Ana María Pérez","Mi nombre es Pedro Luis García Ruiz",
  "me llamo ana pérez lópez","SOY MARÍA DEL CARMEN DE LA CRUZ","Soy Jean-Pierre Díaz Flores"];
const schedules=["A las 6 de la tarde","A las 6 pm","A las 18","A las 7 de la tarde",
  "A las 19","A las 6:30 de la tarde","A las 18:30"];

for(const channel of channels){
  test(channel+" · nombres completos y relojes equivalentes se conservan en el correo",async()=>{
    for(const clause of ["lo dejo aquí","otra vez será","resuelto","ahorita","prefiero pensarlo"]){
      await check(channel,["Soy Ana "+clause],"review");
    }
    for(const name of names)for(const time of schedules){
      for(const parts of [[name,time],[time,name]]){
        const html=await check(channel,parts,"ready");
        assert.ok(html.includes(name) && html.includes(time));
        await check(channel,[...parts,"No me contacten"],"cancelled");
      }
    }
    for(const parts of [["A las 6","A las 18","A las 6 de la tarde"],
      ["A las 6:30 de la tarde","A las 18:30"],["Por la tarde","A las 19"]]){
      await check(channel,parts,"ready");
      await check(channel,[...parts].reverse(),"ready");
    }
    for(const parts of [["A las 6:30 de la tarde","A las 18:45"],
      ["A las 10","Por la tarde"],["A las 6 de la tarde","Por la mañana"],
      ["Soy Ana María Pérez no me contacten"],["Soy Ana María Pérez esperen por favor"]]){
      const status=parts[0].endsWith("no me contacten")?"cancelled":"review";
      await check(channel,parts,status);
    }
  });
}

test("una solicitud conserva su identidad, el motivo y la decisión hasta el panel",async t=>{
  const old=process.env.CHP_CONSULTATION_ONLY;
  process.env.CHP_CONSULTATION_ONLY="true";
  t.after(()=>{if(old==null)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=old;});
  const requests=[[ask,"guest_request"],["Quiero reservar para 9 personas","special_stay"],
    ["Quiero reservar para 2 personas por 6 noches","special_stay"]];
  for(const channel of channels)for(const [text,reason] of requests){
    async function exercise(parts,expected,duplicate=false){
      const rows=parts.map((content,i)=>({content,id:i+2,author:"client",message_type:"text"}));
      const written=[],sent=[];
      const db={query:async(sql,args)=>{
        if(sql.includes("ORDER BY id ASC"))return {rows};
        assert.match(sql,/UPDATE public.meta_conversations/);
        assert.match(sql,/THEN 'review' ELSE 'pending'/);
        assert.match(sql,/ON CONFLICT/);
        written.push(args);
        return {rowCount:duplicate?0:1};
      }};
      const result=await processMetaMessage({channel,text,messageType:"text",externalUserId:"synthetic",messageId:"1"},{
        db,claim:async()=>({id:1}),getHandoff:async()=>false,loadHistory:async()=>[],
        reviewContact:async()=>reason==="guest_request"?"request":"information",
        loadPolicies:async()=>({grupos_8:{review_status:"verified",config:{max_regular_guests:8,max_regular_nights:5}}}),
        inspectPendingContact,notifyHumanAssistance:enqueueHumanAssistanceEmail,
        setHandoff:async()=>{},complete:async()=>{},release:async()=>{},sleep:async()=>{},
        sendReply:async(_,reply)=>{sent.push(reply);return {messages:[{id:"mock"}]}},
        recordOutgoing:async(_,out)=>({...out,status:"sent"})
      });
      assert.equal(result.status,expected,[channel,text,...parts].join(" / "));
      assert.equal(sent.length,Number(expected==="handoff_requested"));
      if(expected==="handoff_requested" || expected==="contact_review" || duplicate){
        assert.equal(written.length,1);
        assert.equal(written[0][0],1);
        assert.equal(written[0][3],parts.length+1);
        assert.equal(written[0][5],reason);
        assert.equal(written[0][6],expected==="contact_review" || duplicate);
      }else assert.equal(written.length,0);
      if(reason==="special_stay" && sent.length){
        assert.match(sent[0],/propuesta personalizada/);
        assert.doesNotMatch(sent[0],/S\/|disponibilidad|confirmada/);
      }
    }
    for(const name of names)for(const time of schedules)await exercise([name,time],"handoff_requested");
    await exercise(["Soy Ana ?"],"contact_review");
    await exercise(["A las 6 de la tarde","A las 8 pm"],"contact_review");
    await exercise(["Soy Ana ?"],"contact_superseded",true);
    await exercise(["Un momento"],"contact_clarification");
    await exercise(["Soy Ana ?","No me contacten"],"contact_withdrawn");
  }
});
