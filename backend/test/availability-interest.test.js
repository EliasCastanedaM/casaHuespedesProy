import test from "node:test";
import assert from "node:assert/strict";
import {enabled,consent,decline,directInterest,hasOffer,offerForAnswer,invitation,extractFacts,missing,INVITE,isStayFactFragment} from "../src/modules/availabilityInterest/interest.logic.js";
import {interestTurn,prepareInterestOffer,activePreparation,addInterestInvitation,buildInterestEmail,buildWhatsAppDraft,processInterestEmails} from "../src/modules/availabilityInterest/interest.service.js";
const on={CHP_CONSULTATION_ONLY:"true",CHP_AVAILABILITY_INTEREST:"true"};
test("both flags required",()=>{assert.equal(enabled(on),true);assert.equal(enabled({}),false);assert.equal(enabled({CHP_AVAILABILITY_INTEREST:"true"}),false);});
test("explicit consent, not generic acknowledgement",()=>{for(const q of ["Sí, quiero","SI QUIERO!","Sí, quiero consultar la disponibilidad"])assert.equal(consent(q),true,q);for(const q of ["sí","ok","gracias","me gusta","no quiero","quiero reservar","sí quiero una pizza"])assert.equal(consent(q),false,q);assert.equal(decline("No, gracias"),true);});
test("explicit direct request receives invitation, not booking",()=>{for(const q of ["Quiero reservar una doble","Quiero consultar disponibilidad","¿Hay una doble disponible mañana?"])assert.equal(directInterest(q),true,q);assert.equal(directInterest("¿Cuánto cuesta la doble?"),false);assert.equal(hasOffer(invitation("Quiero reservar una doble")),true);});
test("offer appended only for grounded room information",()=>{assert.equal(hasOffer(offerForAnswer("precio de la doble","Doble - 2 Camas: S/ 160 por noche")),true);assert.equal(offerForAnswer("¿Tienen piscina?","No tenemos piscina."),"No tenemos piscina.");assert.equal(offerForAnswer("precio doble sin reservar","Doble: S/ 160"),"Doble: S/ 160");});
test("capture literal facts without inventing dates or ages",()=>{const f=extractFacts(["Somos dos adultos y un niño de 5 años","La doble","Del 20 al 22 de diciembre","vista al mar"]);assert.equal(f.room_name,"Doble - 2 Camas");assert.equal(f.reference_rate,null);assert.match(f.dates_text,/20 al 22/);assert.match(f.guests_text,/5 años/);assert.equal(missing(f).length,0);assert.equal(missing(extractFacts(["Sí, quiero"])).length,3);});
test("email escapes user input and links to protected request, no confirmation",()=>{const r=buildInterestEmail({id:12,channel:"whatsapp",external_user_id:"51900000000",customer_name:"<script>",reference_rate:160});assert.match(r.html,/&lt;script&gt;/);assert.doesNotMatch(r.html,/<script>/);assert.match(r.html,/https:\/\/wa.me\/51900000000\?text=/);assert.doesNotMatch(r.html,/\/admin\/mensajes/);assert.match(r.html,/No se ha creado ni bloqueado/);});
test("consent without delivered prior offer never writes a request",async()=>{
 const saved={};for(const [k,v] of Object.entries(on)){saved[k]=process.env[k];process.env[k]=v;}
 try{
  const calls=[];const db={query:async(sql)=>{calls.push(sql);return {rows:[]};}};
  const r=await interestTurn({channel:"whatsapp",externalUserId:"test",messageType:"text",text:"Sí, quiero"},42,db);
  assert.match(r.reply,/qué habitación prefiere/);assert.equal(hasOffer(r.reply),false);assert.equal(calls.some(x=>x.startsWith("INSERT")),false);
 }finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});
test("legacy or incomplete offer never writes a request",async()=>{
 const saved={};for(const [k,v] of Object.entries(on)){saved[k]=process.env[k];process.env[k]=v;}
 try{
  const calls=[];const db={query:async(sql,params)=>{calls.push({sql,params});if(sql.startsWith("SELECT id,author"))return {rows:[{id:40,author:"assistant",content:invitation("quiero una doble"),status:"read",created_at:new Date()}]};if(sql.startsWith("SELECT content"))return {rows:[{content:"Somos dos adultos"},{content:"La doble"}]};return {rows:[]};}};
  const r=await interestTurn({channel:"whatsapp",externalUserId:"test",messageType:"text",text:"Sí, quiero"},42,db);
  assert.match(r.reply,/fechas de ingreso y salida/);assert.equal(hasOffer(r.reply),false);assert.equal(calls.some(x=>x.sql.startsWith("INSERT")),false);
 }finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});
test("complete delivered summary and explicit consent creates only one request",async()=>{
 const saved={};for(const [k,v] of Object.entries(on)){saved[k]=process.env[k];process.env[k]=v;}
 try{
  const base={channel:"whatsapp",externalUserId:"test",messageType:"text"};
  const data=[{content:"La doble"},{content:"del 28 al 30 de diciembre"},{content:"Somos dos adultos"}];
  let offer="";const calls=[];const db={query:async(sql,params)=>{calls.push({sql,params});if(sql.startsWith("SELECT id,author"))return {rows:[{id:40,author:"assistant",content:offer,status:"read",created_at:new Date()}]};if(sql.startsWith("SELECT content"))return {rows:data.slice()};if(sql.startsWith("INSERT"))return {rows:[{id:1}]};return {rows:[]};}};
  offer=await prepareInterestOffer({...base,text:"La doble"},40,"",db);
  assert.match(offer,/Resumen de su solicitud/);assert.equal(hasOffer(offer),true);
  const r=await interestTurn({...base,text:"Sí, quiero"},42,db);
  assert.match(r.reply,/quedó registrada/);const insert=calls.find(x=>x.sql.startsWith("INSERT"));assert.ok(insert);assert.match(insert.sql,/ON CONFLICT DO NOTHING/);assert.equal(insert.params.at(-1),"new");assert.equal(insert.params[4],"Doble - 2 Camas");
 }finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});
test("old incoming message cannot mutate a consented request",async()=>{
 const saved={};for(const [k,v] of Object.entries(on)){saved[k]=process.env[k];process.env[k]=v;}
 try{
  const calls=[];const db={query:async(sql)=>{calls.push(sql);return {rows:[{id:1,status:"collecting",consent_message_id:42}]};}};
  const r=await interestTurn({channel:"whatsapp",externalUserId:"test",messageType:"text",text:"del 28 al 30 de diciembre"},30,db);assert.deepEqual(r,{skip:true});assert.equal(calls.length,1);
 }finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});
test("WhatsApp draft uses only a validated WhatsApp number and recorded facts",()=>{
 const row={id:12,channel:"whatsapp",external_user_id:"51900000000",customer_name:"Elías Castañeda",room_name:"Matrimonial Ejecutiva",dates_text:"del 28 al 30 de diciembre",guests_text:"dos personas",preferences_text:"vista al mar"};
 const draft=buildWhatsAppDraft(row);const u=new URL(draft.url);
 assert.equal(u.origin,"https://wa.me");assert.equal(u.pathname,"/51900000000");assert.equal(u.searchParams.get("text"),draft.text);
 assert.match(draft.text,/Hola, Elías/);assert.match(draft.text,/Matrimonial Ejecutiva/);assert.match(draft.text,/dos personas/);assert.match(draft.text,/del 28 al 30 de diciembre/);assert.match(draft.text,/vista al mar/);
 assert.match(buildInterestEmail(row).html,/Responder por WhatsApp/);assert.match(buildInterestEmail(row).html,/https:\/\/wa.me\/51900000000\?text=/);
 assert.equal(buildWhatsAppDraft({...row,channel:"instagram"}),null);
 assert.equal(buildWhatsAppDraft({...row,external_user_id:"https://malicious.example/51900000000"}),null);
 assert.doesNotMatch(buildWhatsAppDraft({...row,room_name:"Sin preferencia (por definir)"}).text,/Habitación de interés/);
 assert.equal(hasOffer(invitation("quiero una doble")),true);
});
test("worker does not send while recipient verification flag is off",async()=>{
 const saved={};for(const [k,v] of Object.entries({...on,CHP_AVAILABILITY_EMAIL_ENABLED:"false"})){saved[k]=process.env[k];process.env[k]=v;}
 try{const calls=[];await processInterestEmails({query:async(s)=>{calls.push(s);return{rows:[]};}},async()=>{throw Error("must not send");});assert.equal(calls.length,1);assert.match(calls[0],/collect_until/);}
 finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});

test("definitive invitation and explicit consent are different from dates and legacy offers",()=>{
 assert.equal(directInterest("Quiero hospedarme del 28 al 30 de diciembre"),true);
 assert.equal(consent("Quiero hospedarme del 28 al 30 de diciembre"),false);
 assert.equal(hasOffer("¿Te gustaría consultar la disponibilidad de esta habitación? Para continuar, escribe «Sí, quiero»."),false);
 assert.equal(hasOffer(INVITE),true);
});
test("worker only activates handoff after accepted email for definitive offer",async()=>{
 const saved={};for(const [k,v] of Object.entries({...on,CHP_AVAILABILITY_EMAIL_ENABLED:"true"})){saved[k]=process.env[k];process.env[k]=v;}
 try{
  let claimed=false;const calls=[];
  const db={query:async(sql,params)=>{calls.push({sql,params});if(sql.includes("FOR UPDATE SKIP LOCKED")&&!claimed){claimed=true;return {rows:[{id:1,attempts:1}]};}return {rows:[]};}};
  await processInterestEmails(db,async()=>"provider-id");
  const marked=calls.find(c=>c.sql.includes("handoff_active=true"));assert.ok(marked);assert.equal(marked.params[1],"provider-id");assert.equal(marked.params[2],INVITE);
  assert.match(marked.sql,/handoff_resolved_at<=m.created_at/);
  claimed=false;calls.length=0;
  await processInterestEmails(db,async()=>{throw Object.assign(Error("rejected"),{definitive:true});});
  assert.equal(calls.some(c=>c.sql.includes("handoff_active=true")),false);
 }finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});

test("availability preparation survives breakfast question and restores summary",async()=>{
 const saved={};for(const [k,v] of Object.entries(on)){saved[k]=process.env[k];process.env[k]=v;}
 try{
  const now=new Date();
  const messages=[{author:"assistant",content:"Sí, el desayuno está incluido.",status:"read",created_at:now},{author:"client",content:"¿El desayuno está incluido?",status:"received",created_at:now},{author:"assistant",content:"Para preparar su solicitud, indíqueme qué habitación prefiere.",status:"read",created_at:now},{author:"client",content:"Quiero hospedarme del 28 al 30 de diciembre.",status:"received",created_at:now}];
  const data=[{content:"¿Qué habitaciones tienen para dos personas?"},{content:"Quiero hospedarme del 28 al 30 de diciembre."},{content:"¿El desayuno está incluido?"}];
  const db={query:async(sql)=>{if(sql.includes("SELECT id,author")&&sql.includes("LIMIT 40"))return {rows:messages.slice()};if(sql.startsWith("SELECT content"))return {rows:data.slice().reverse()};return {rows:[]};}};
  const msg={channel:"whatsapp",externalUserId:"test",messageType:"text",text:"¿El desayuno está incluido?"};
  const answer=await addInterestInvitation(msg,42,"Sí, el desayuno está incluido. 😊",db);
  assert.match(answer,/desayuno está incluido/);assert.doesNotMatch(answer,/qué habitación prefiere/);assert.equal(hasOffer(answer),false);
  const selection=await interestTurn({...msg,text:"Prefiero la Matrimonial Ejecutiva."},44,db);
  assert.match(selection.reply,/Resumen de su solicitud/);assert.match(selection.reply,/Matrimonial Ejecutiva/);assert.match(selection.reply,/28 al 30 de diciembre/);assert.match(selection.reply,/dos personas/);assert.equal(hasOffer(selection.reply),true);
  messages.unshift({author:"client",content:"No, gracias.",created_at:now});
  assert.equal(await activePreparation(msg,45,db),false);
  messages[0].content="Hola, buenas tardes.";
  assert.equal(await activePreparation(msg,45,db),false);
 }finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});

test("interest email shows exactly one response action appropriate to the source channel",()=>{
 const row={id:7,channel:"whatsapp",external_user_id:"51900000000",customer_name:"Ana",room_name:"Matrimonial Ejecutiva",dates_text:"28 al 30 de diciembre"};
 const whatsapp=buildInterestEmail(row).html;
 assert.match(whatsapp,/Responder por WhatsApp/);
 assert.match(whatsapp,/https:\/\/wa.me\/51900000000\?text=/);
 assert.doesNotMatch(whatsapp,/Abrir conversación en el panel administrativo/);
 for(const channel of ["instagram","facebook"]){
  const html=buildInterestEmail({...row,channel,external_user_id:"1234567890123456"}).html;
  assert.ok(html.includes("/admin/mensajes?channel="+channel+"&amp;contact=1234567890123456"));
  assert.match(html,/Abrir conversación en el panel administrativo/);
  assert.doesNotMatch(html,/wa\.me\/|Responder por WhatsApp|Mensaje sugerido para el huésped/);
 }
 const fallback=buildInterestEmail({...row,external_user_id:"PE.123456789"}).html;
 assert.match(fallback,/Abrir conversación en el panel administrativo/);
 assert.doesNotMatch(fallback,/wa\.me\//);
});

test("couple and approximate dates are retained without inventing arrival or asking occupancy again",()=>{
 const facts=extractFacts(["Una consulta,yo había preguntado acerca de un departamento con vista al mar","Iré con mi pareja","Y es la próxima semana"]);
 assert.equal(facts.guests_text,"Una pareja (2 personas)");
 assert.equal(facts.dates_text,"Y es la próxima semana");
 assert.equal(facts.preferences_text,"vista al mar");
 assert.ok(missing(facts).includes("sus fechas de ingreso y salida"));
 assert.ok(!missing(facts).some(x=>x.includes("adultos")));
 assert.equal(extractFacts(["Voy con mi pareja y mi hijo"]).guests_text,undefined);
 for(const phrase of ["Iré con mi pareja","Y es la próxima semana"])assert.equal(isStayFactFragment(phrase),true);
 for(const phrase of ["Sí, quiero","Quiero más información","¿Cuánto cuesta?","Quiero reservar","No, gracias"])assert.equal(isStayFactFragment(phrase),false);
});
test("informational questions do not repeat forms or register a lead; availability still starts preparation",async()=>{
 const saved={};for(const [k,v] of Object.entries(on)){saved[k]=process.env[k];process.env[k]=v;}
 try{
  const calls=[];
  const recent=[{content:"Iré con mi pareja"},{content:"Y es la próxima semana"}];
  const db={query:async(sql)=>{calls.push(sql);if(sql.startsWith("SELECT content"))return {rows:recent.slice().reverse()};return {rows:[]};}};
  const base={channel:"whatsapp",externalUserId:"test",messageType:"text"};
  const price={...base,text:"Lo q deseo es la tarifa de habitación con vista al mar"};
  assert.equal(await interestTurn(price,42,db),null);
  const answer=await addInterestInvitation(price,42,"Familiar 2: S/ 280 en la web; tarifa por confirmar.",db);
  assert.doesNotMatch(answer,/Para preparar su solicitud/);
  assert.match(answer,/Quiero consultar disponibilidad/);
  const prep=await interestTurn({...base,text:"Quiero consultar disponibilidad"},43,db);
  assert.match(prep.reply,/fechas de ingreso y salida/);
  assert.doesNotMatch(prep.reply,/cuántos adultos/);
  assert.equal(hasOffer(prep.reply),false);
  assert.equal(calls.some(x=>x.startsWith("INSERT")),false);
 }finally{for(const k of Object.keys(saved)){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});
