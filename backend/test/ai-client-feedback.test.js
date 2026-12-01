import './helpers/booking-fixture-clock.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import OpenAI from 'openai';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { generateAiReply } from '../src/modules/ai/ai.service.js';
import { processMetaMessage } from '../src/modules/meta/meta.service.js';
import { handleGlobalReservationTurn } from '../src/modules/ai/ai.reservation.js';
import { handleQuoteDialogue } from '../src/modules/ai/ai.quote-dialogue.js';
import { referencedQuotedOption } from '../src/modules/ai/ai.quote-choice.js';
import { classifyServiceInquiry } from '../src/modules/ai/ai.services-info.js';
import { REQUEST_PLAN_PROMPT, fallbackRequests, validateRequestPlan } from '../src/modules/ai/ai.requests.js';

const NOW=new Date('2026-11-29T20:00:00Z');
const COMPARISON='Cual es la diferencia entre la triple y la familiar?';
const OBJECTION='Me interesa la familiar pero es muy cara';
const fixture=[
  ['doble','Doble - 2 Camas',2,'2 camas de 1½ plazas',[120,140]],
  ['triple','Triple - 3 Camas',3,'3 camas de 1½ plazas',[170,190,210]],
  ['familiar','Familiar 1',5,'2 camas de 2 plazas + 3 camas de 1½ plazas',[170,190,210,230,250]],
  ['familiar-2','Familiar 2',5,'1 cama de 2 plazas + 2 camas de 1½ plazas + 1 cama de 1 plaza',[170,190,210,230,250]],
].map(([slug,name,capacity,bed_description,rates])=>({slug,name,capacity,bed_description,is_active:true,
  price_per_night:rates.at(-1),occupancy_rates:Object.fromEntries(rates.map((value,i)=>[i+1,value]))}));
const initial={whatsapp_mvp:{state:'collecting',awaiting:'pets',language:'es',
  check_in:'2027-01-19',check_out:'2027-01-20',adults:2,children:2,child_ages:[8,3],total_guests:4}};

function setup(t,channel='instagram') {
  const categories=structuredClone(fixture),contexts=new Map(),blocked=new Set(),notices=[],storedHistory=[],deliveries=[];
  let inventoryReads=0,providerCalls=0;
  const key=env.openai.apiKey;env.openai.apiKey='synthetic-no-network';t.after(()=>{env.openai.apiKey=key;});
  t.mock.method(pool,'connect',async()=>{throw Error('No booking transaction authorized by this regression');});
  t.mock.method(pool,'query',async(sql,values=[])=>{
    assert.doesNotMatch(sql,/INSERT INTO (?:public\.)?(?:bookings|payments|customers)\b/i);
    if(sql.includes('FROM room_categories rc'))return {rows:categories};
    if(sql.includes('FROM public.room_category_occupancy_rates'))return {rows:categories.flatMap(c=>Object.entries(c.occupancy_rates).map(([occupancy,amount])=>({category_slug:c.slug,occupancy,amount})))};
    if(sql.includes('WITH requested_range')) {inventoryReads++;return {rows:categories.map((c,i)=>({id:i+1,category_slug:c.slug,room_number:String(200+i),view_type:'Vista interior',amenities:[],availability_status:blocked.has(c.slug)?'blocked':'available'}))};}
    if(sql.includes('SELECT booking_context'))return {rows:[{booking_context:structuredClone(contexts.get(values[1])||initial),booking_context_expires_at:new Date(Date.now()+86400000)}]};
    if(sql.includes('INSERT INTO ai_conversations')&&sql.includes('booking_context')){contexts.set(values[1],JSON.parse(values[2]));return {rows:[]};}
    if(sql.includes('SELECT author, content'))return {rows:storedHistory.filter(m=>m.author!=='system').slice(-20).toReversed()};
    throw Error('Unexpected regression SQL: '+sql.slice(0,80));
  });
  t.mock.method(OpenAI.Responses.prototype,'create',async request=>{
    providerCalls++;
    assert.equal(request.instructions,REQUEST_PLAN_PROMPT,'all quote decisions must be literal/domain decisions');
    return {status:'completed',output_text:JSON.stringify({in_scope:true,requests:[
      {topic:'rooms',evidence:COMPARISON,source:'current'},
      {topic:'services',evidence:COMPARISON,source:'current'},
    ]})};
  });
  const id='client-feedback-'+channel;
  const remember=(author,content)=>storedHistory.push({author,content,created_at:NOW.toISOString()});
  return {categories,contexts,blocked,notices,deliveries,storedHistory,id,state:()=>contexts.get(id)?.whatsapp_mvp,
    inventoryReads:()=>inventoryReads,providerCalls:()=>providerCalls,
    send:async(message,history=[])=>{
      remember('client',message);
      const result=await generateAiReply({channel,externalUserId:id,message,history,now:NOW},{onProcessing:async text=>notices.push(text)});
      remember('assistant',result.reply);return result;
    },
    sendViaMeta:async text=>{
      remember('client',text);
      return processMetaMessage({channel,externalUserId:id,messageId:'synthetic-'+storedHistory.length,messageType:'text',text},{
        claim:async()=>({id:storedHistory.length}),release:async(_message,error)=>{throw error;},complete:async()=>{},
        getHandoff:async()=>false,loadHistory:async()=>[],
        generateReply:(input,options)=>generateAiReply({...input,now:NOW},options),
        sendReply:async(_message,content)=>{deliveries.push(content);return {messages:[{id:'synthetic-out-'+deliveries.length}]};},
        recordOutgoing:async(_message,content,author,_sent,error,_db,outgoing)=>{
          if(error)throw error;remember(author,content);if(author==='system')notices.push(content);
          return {...outgoing,status:'sent'};
        },sleep:async()=>{},
      });
    }};
}

test('comparar triple y familiar no crea una petición de servicios, tampoco por un plan incorrecto del modelo',()=>{
  assert.equal(classifyServiceInquiry(COMPARISON).kind,'none');
  assert.deepEqual(fallbackRequests(COMPARISON).map(r=>r.topic),['rooms']);
  assert.deepEqual(validateRequestPlan({in_scope:true,requests:[{topic:'services',evidence:COMPARISON,source:'current'}]},COMPARISON),[]);
  assert.deepEqual(validateRequestPlan({in_scope:true,requests:[{topic:'services',evidence:'la familiar',source:'current'}]},COMPARISON),[]);
  const mixed=COMPARISON+' ¿Tienen sauna?';
  assert.equal(validateRequestPlan({in_scope:true,requests:[{topic:'services',evidence:'sauna',source:'current'}]},mixed).length,1);
  assert.equal(classifyServiceInquiry('¿Tienen WiFi y masajes?').unknown,true);
  assert.equal(classifyServiceInquiry('¿Cuál es la diferencia entre triple y familiar? ¿Tienen sauna?').kind,'specific');
});

for(const channel of ['instagram','whatsapp','facebook']) test(channel+': secuencia completa de las capturas conserva Familiar 1 al confirmar',async t=>{
  const db=setup(t,channel);
  const first=await db.send('No');
  assert.match(first.reply,/Doble - 2 Camas.*160\.00/);
  assert.match(first.reply,/Familiar 1.*210\.00/);
  const before=structuredClone(db.state());
  const comparison=await db.send(COMPARISON);
  assert.match(comparison.reply,/Triple - 3 Camas[\s\S]*Familiar 1/);
  assert.doesNotMatch(comparison.reply,/Familiar 2|capacidad|servicios|no contamos|\/servicios/i);
  assert.deepEqual(db.state(),before);
  const budget=await db.send(OBJECTION);
  assert.match(budget.reply,/alternativa más económica a Familiar 1/);
  assert.equal(db.state().category_slug,'doble','asking about an alternative is not a selection');
  const keep=await db.send('No');
  assert.match(keep.reply,/elegir.*Familiar 1/);
  const chosen=await db.send('Si');
  assert.match(chosen.reply,/^Familiar 1.*210\.00/);
  assert.doesNotMatch(chosen.reply,/Doble|Triple/);
  assert.equal(db.state().category_slug,'familiar');
  assert.equal(db.state().guest_reservation_consent,undefined);
  const notices=db.notices.length,reads=db.inventoryReads();
  const accepted=await db.send('Si quiero');
  assert.equal(accepted.mode,'reservation_interest_confirmed');
  assert.equal(db.state().category_slug,'familiar');
  assert.equal(db.state().state,'handoff');
  assert.equal(db.state().guest_reservation_consent.confirmed,true);
  assert.equal(db.notices.length,notices,'do not repeat the processing notice on acceptance');
  assert(db.inventoryReads()>reads,'acceptance still rechecks availability');
  assert.equal(db.providerCalls(),1,'only comparison planning calls the provider');
});

for(const channel of ['instagram','whatsapp','facebook']) test(channel+': comparación breve y cierre real no insisten ni vuelven a cotizar',async t=>{
  const db=setup(t,channel);
  await db.sendViaMeta('No');await db.sendViaMeta(COMPARISON);
  assert.match(db.deliveries.at(-1),/La diferencia está en las camas/);
  assert.match(db.deliveries.at(-1),/Familiar 1: 5 camas: 2 de 2 plazas y 3 de 1½ plazas/);
  assert.doesNotMatch(db.deliveries.at(-1),/Familiar 2|capacidad|servicios/);
  await db.sendViaMeta(OBJECTION);await db.sendViaMeta('Si por favor');
  assert.match(db.deliveries.at(-1),/alternativa a Familiar 1[\s\S]*Doble/);
  const reads=db.inventoryReads(),calls=db.providerCalls();
  for(const text of ['Gracias lo pensaré','No está bien por ahora','Nada estoy bien']) {
    const before=db.deliveries.length;
    await db.sendViaMeta(text);
    assert.equal(db.deliveries.length,before+1);
    assert.doesNotMatch(db.deliveries.at(-1),/\?|cambiar|S\/|reservar esta/i);
    assert.equal(db.state().state,'browsing');
    assert.equal(db.state().reservation_offer,undefined);
    assert.equal(db.state().guest_reservation_consent,undefined);
  }
  assert.equal(db.inventoryReads(),reads);
  assert.equal(db.providerCalls(),calls,'pausing does not ask the model to invent a correction');
  assert.equal(db.notices.length,1);
});

for(const channel of ['instagram','whatsapp','facebook']) test(channel+': Meta entrega una sola respuesta al elegir Familiar y al aceptar',async t=>{
  const db=setup(t,channel);
  await db.sendViaMeta('No');
  assert.equal(db.notices.length,1);
  const initialDeliveries=channel==='instagram'?3:2; // Instagram adds the native room-link button.
  assert.equal(db.deliveries.length,initialDeliveries,'only the first quote sends a processing notice');
  const reads=db.inventoryReads();
  await db.sendViaMeta('Familiar');
  assert.equal(db.deliveries.length,initialDeliveries+1,'selection must not send another processing notice');
  assert.match(db.deliveries.at(-1),/^Familiar 1.*210\.00/);
  assert(db.inventoryReads()>reads,'selection still rechecks inventory');
  assert.equal(db.state().guest_reservation_consent,undefined);
  await db.sendViaMeta('Si quiero');
  assert.equal(db.deliveries.length,initialDeliveries+2);
  assert.equal(db.notices.length,1);
  assert.equal(db.state().category_slug,'familiar');
  assert.equal(db.state().state,'handoff');
  assert.equal(db.providerCalls(),0,'an unambiguous category does not need the model');
});

for(const channel of ['instagram','whatsapp','facebook']) test(channel+': comparación, objeción y confirmación conservan el historial en la entrega Meta',async t=>{
  const db=setup(t,channel);await db.sendViaMeta('No');await db.sendViaMeta(COMPARISON);
  assert.doesNotMatch(db.deliveries.at(-1),/servicios|no contamos/i);
  await db.sendViaMeta(OBJECTION+'?');
  assert.match(db.deliveries.at(-1),/alternativa más económica a Familiar 1/);
  await db.sendViaMeta('No');await db.sendViaMeta('Si');
  assert.match(db.deliveries.at(-1),/^Familiar 1.*210\.00/);
  assert.equal(db.state().guest_reservation_consent,undefined);
  await db.sendViaMeta('Si quiero');
  assert.equal(db.state().state,'handoff');
  assert.equal(db.state().category_slug,'familiar');
  assert.equal(db.notices.length,1);
  assert.equal(db.deliveries.length,channel==='instagram'?8:7);
});

test('comparar nombres plurales y habitaciones no añade un servicio desconocido',()=>{
  for(const text of ['¿Cuál es la diferencia entre la triple y las familiares?',
    '¿Qué diferencia hay entre la doble y las habitaciones familiares?',
    '¿Qué diferencia hay entre la triple y la habitación familiar?',
    'Compara la familiar y las triples']) {
    assert.equal(classifyServiceInquiry(text).kind,'none',text);
    assert.deepEqual(fallbackRequests(text).map(r=>r.topic),['rooms']);
  }
  assert.equal(classifyServiceInquiry('¿Qué diferencia hay entre triple y familiar? ¿Y el sauna?').unknown,true);
});

for(const channel of ['instagram','whatsapp','facebook']) test(channel+': una pregunta guardada por la versión anterior vincula el sí a Familiar 1',async t=>{
  const db=setup(t,channel);await db.sendViaMeta('No');
  // Legacy drafts did not persist pending_quote_choice; the sent question is
  // the only reliable reference, not the default Double quote in the draft.
  db.storedHistory.push({author:'assistant',content:'¿Deseas elegir la habitación Familiar 1? 😊',created_at:NOW.toISOString()});
  await db.sendViaMeta('Si');
  assert.match(db.deliveries.at(-1),/^Familiar 1.*210\.00/);
  assert.equal(db.state().category_slug,'familiar');
  assert.equal(db.state().guest_reservation_consent,undefined);
  assert.equal(db.notices.length,1);
});

test('una pregunta antigua o del operador no autoriza elegir la categoría ni aceptar',async t=>{
  const db=setup(t);await db.send('No');
  const context={whatsapp_mvp:structuredClone(db.state())};
  const stale=handleQuoteDialogue({message:'Si quiero',context,categories:db.categories,now:NOW,
    history:[{author:'assistant',content:'¿Deseas elegir la habitación Familiar 1? 😊',created_at:'2026-11-28T20:00:00Z'}]});
  assert.equal(stale.action,undefined);
  assert.equal(stale.context.whatsapp_mvp.reservation_offer,undefined);
  await db.send('Me interesa Familiar 1');
  const interrupted=handleQuoteDialogue({message:'Si',context:{whatsapp_mvp:db.state()},categories:db.categories,now:NOW,
    history:[{author:'assistant',content:'¿Deseas elegir la habitación Familiar 1? 😊'},
      {author:'admin',content:'¿Quieres que te llamemos?'}]});
  assert.equal(interrupted.action,undefined);
  assert.equal(interrupted.context.whatsapp_mvp.pending_quote_choice,undefined);
});

test('familiar genérica con dos familiares ofrecidas pide aclaración y no usa la Doble previa',()=>{
  const quote_options=fixture.map(c=>({category_slug:c.slug,category_name:c.name}));
  for(const message of ['Familiar','Me interesa la familiar pero es muy cara?']) {
    const result=handleQuoteDialogue({message,context:{whatsapp_mvp:{state:'quoted',category_slug:'doble',quote_options}},categories:fixture,now:NOW});
    assert.equal(result.action,undefined);
    assert.match(result.reply,/Familiar 1.*Familiar 2/);
    assert.equal(result.context.whatsapp_mvp.category_selection_pending,true);
    assert.equal(result.context.whatsapp_mvp.reservation_offer,undefined);
  }
});

test('sí a ver algo más económico muestra una alternativa, no acepta reservarla',async t=>{
  const db=setup(t);await db.send('No');await db.send(OBJECTION);
  const alternative=await db.send('Si');
  assert.match(alternative.reply,/alternativa a Familiar 1/);
  assert.match(alternative.reply,/Doble - 2 Camas.*160\.00/);
  assert.doesNotMatch(alternative.reply,/210\.00|No hay una opción/);
  assert.equal(db.state().guest_reservation_consent,undefined);
  assert.equal(db.state().state,'quoted');
});

test('interés sin objeción guarda una pregunta ligada a la categoría, y permite cambiarla expresamente',async t=>{
  const db=setup(t);await db.send('No');
  assert.match((await db.send('Me interesa la familiar')).reply,/elegir.*Familiar 1/);
  await db.send('Sí quiero');
  assert.equal(db.state().category_slug,'familiar');
  assert.equal(db.state().guest_reservation_consent,undefined,'yes selects the category, not a booking');
  const changed=await db.send('Prefiero Familiar 2');
  assert.match(changed.reply,/Familiar 2/);
  assert.equal(db.state().category_slug,'familiar-2');
  assert.equal(db.state().pending_quote_choice,undefined);
});

test('categoría elegida sin unidades disponibles no se sustituye antes de pedir permiso',async t=>{
  const db=setup(t);await db.send('No');await db.send('Me interesa la familiar');db.blocked.add('familiar');
  const unavailable=await db.send('Si');
  assert.match(unavailable.reply,/No puedo confirmar Familiar 1[\s\S]*otra categoría/);
  assert.doesNotMatch(unavailable.reply,/Doble|160\.00/);
  assert.equal(db.state().category_slug,'familiar');
  assert.equal(db.state().pricing_quote,undefined);
  assert.equal(db.state().reservation_offer,undefined);
  const alternative=await db.send('Si');
  assert.match(alternative.reply,/alternativa a Familiar 1[\s\S]*Doble/);
  assert.equal(db.state().guest_reservation_consent,undefined);
});

test('cambio de tarifa durante la aceptación muestra el nuevo cálculo y vuelve a pedir consentimiento',async t=>{
  const db=setup(t);await db.send('No');await db.send('Me interesa la familiar');await db.send('Si');
  db.categories.find(c=>c.slug==='familiar').occupancy_rates[2]=200;
  const changed=await db.send('Si quiero');
  assert.match(changed.reply,/Familiar 1.*220\.00/);
  assert.equal(changed.mode,'occupancy_quote');
  assert.equal(db.state().guest_reservation_consent,undefined);
});

test('si la Familiar deja de estar disponible al aceptar, pide permiso antes de ofrecer otra categoría',async t=>{
  const db=setup(t);await db.send('No');await db.send('Me interesa la familiar');await db.send('Si');
  db.blocked.add('familiar');
  const changed=await db.send('Si quiero');
  assert.match(changed.reply,/No puedo confirmar Familiar 1[\s\S]*otra categoría/);
  assert.doesNotMatch(changed.reply,/Doble|160\.00/);
  assert.equal(db.state().guest_reservation_consent,undefined);
  assert.equal(db.state().category_slug,'familiar');
});

test('la confirmación en inglés también queda ligada a la categoría y no autoriza la reserva',()=>{
  const categories=fixture.map(c=>({...c,name:c.slug==='familiar'?'Family 1':c.name}));
  const context={whatsapp_mvp:{...initial.whatsapp_mvp,state:'quoted',language:'en',quote_options:categories.map(c=>({category_slug:c.slug,category_name:c.name}))}};
  const asked=handleQuoteDialogue({message:'I am interested in familiar 1 but it is too expensive',context,categories,now:NOW});
  assert.match(asked.reply,/less expensive alternative to Family 1/);
  const answer=handleQuoteDialogue({message:'yes please',context:asked.context,categories,now:NOW});
  assert.equal(answer.cheaper,true);
  assert.equal(answer.comparisonCategory,'familiar');
  assert.equal(answer.context.whatsapp_mvp.guest_reservation_consent,undefined);
});

test('confirmaciones vencidas, de otra pregunta o con datos cambiados no seleccionan ni aceptan la cotización',async t=>{
  const db=setup(t);await db.send('No');await db.send('Me interesa la familiar');
  const snapshot={whatsapp_mvp:structuredClone(db.state())};
  for(const modify of [
    state=>{state.pending_quote_choice.expires_at='2020-01-01T00:00:00Z';},
    state=>{state.adults=3;},
  ]) {
    const context=structuredClone(snapshot);modify(context.whatsapp_mvp);
    const result=handleQuoteDialogue({message:'Si quiero',context,categories:db.categories,now:NOW});
    assert.equal(result.action,undefined);
    assert.equal(result.mode,'room_category_choice');
    assert.equal(result.context.whatsapp_mvp.pending_quote_choice,undefined);
  }
  const interrupted=handleQuoteDialogue({message:'Si',context:snapshot,categories:db.categories,now:NOW,
    history:[{author:'assistant',content:'¿Quieres conocer los servicios?'}]});
  assert.equal(interrupted.mode,'room_category_choice');
  const past=handleGlobalReservationTurn({message:'Si',context:snapshot,categories:db.categories,now:new Date('2027-01-21T20:00:00Z')});
  assert.equal(past.action,undefined);
  assert.equal(past.context.whatsapp_mvp.awaiting,'dates');
});

test('referencias ambiguas, comparaciones e hipótesis nunca eligen una familiar por su cuenta',()=>{
  const options=fixture.map(c=>({category_slug:c.slug,category_name:c.name}));
  assert.equal(referencedQuotedOption('la familiar',options),null);
  assert.equal(referencedQuotedOption('triple y familiar 1',options),null);
  const context={whatsapp_mvp:{state:'quoted',quote_options:options}};
  for(const message of [COMPARISON,'¿Y si elijo Familiar 1?','No me interesa Familiar 1','Me interesa Familiar 1 para tres adultos'])
    assert.equal(handleQuoteDialogue({message,context,categories:fixture,now:NOW}),null,message);
});
