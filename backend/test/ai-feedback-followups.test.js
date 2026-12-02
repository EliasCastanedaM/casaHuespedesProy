import test from 'node:test';
import assert from 'node:assert/strict';
import OpenAI from 'openai';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { generateAiReply } from '../src/modules/ai/ai.service.js';
import { REQUEST_PLAN_PROMPT } from '../src/modules/ai/ai.requests.js';
import { HOTEL_SCOPE_CLASSIFIER_PROMPT } from '../src/modules/ai/ai.scope.js';
import { resolveRoomComparison } from '../src/modules/ai/ai.room-followup.js';
import { groupDistributionUnderstanding } from '../src/modules/ai/ai.commercial-requests.js';
import { handleGlobalReservationTurn } from '../src/modules/ai/ai.reservation.js';
import { staySummaryFields, formatStaySummary } from '../src/modules/ai/ai.stay-summary.js';
import { feedbackConversation } from './fixtures/guest-feedback-20261202.js';

const NOW=new Date('2026-12-02T05:00:00Z');
const categories=[
  ['matrimonial','Matrimonial Estándar',2,'1 cama de 2 plazas',[100,120],'Vista interior.'],
  ['matrimonial-ejecutiva','Matrimonial Ejecutiva',2,'1 cama de 2 plazas',[120,140],'Vista interior y vista al mar desde segunda fila según la unidad.'],
  ['doble','Doble - 2 Camas',2,'2 camas de 1½ plazas',[120,140],'Vista interior.'],
  ['triple','Triple - 3 Camas',3,'3 camas de 1½ plazas',[170,190,210],'Vista interior.'],
  ['familiar','Familiar 1',5,'2 camas de 2 plazas + 3 camas de 1½ plazas',[170,190,210,230,250],'Segundo piso y vista interior.'],
  ['familiar-2','Familiar 2',5,'1 cama de 2 plazas + 2 camas de 1½ plazas + 1 cama de 1 plaza',[170,190,210,230,250],'Cuarto piso, acceso directo a terraza y vista al mar.'],
].map(([slug,name,capacity,bed_description,rates,description])=>({slug,name,capacity,bed_description,description,is_active:true,price_per_night:rates.at(-1),occupancy_rates:Object.fromEntries(rates.map((amount,i)=>[i+1,amount]))}));
const rooms=categories.map((c,i)=>({id:i+1,category_slug:c.slug,room_number:String(200+i),floor_number:c.slug==='matrimonial-ejecutiva'?1:c.slug==='familiar-2'?4:2,
  view_type:c.slug==='familiar-2'?'Acceso directo a terraza y vista al mar':'Vista interior',availability_status:'available',room_count:1}));

function setup(t,channel) {
  const contexts=new Map(),history=[],calls=[];const key=env.openai.apiKey;
  env.openai.apiKey='synthetic-no-network';t.after(()=>{env.openai.apiKey=key;});
  t.mock.method(pool,'connect',async()=>{throw Error('Transactions forbidden in conversational regression');});
  t.mock.method(pool,'query',async(sql,values=[])=>{
    assert.doesNotMatch(sql,/INSERT INTO (?:public\.)?(?:bookings|customers|payments)\b/i);
    if(sql.includes('FROM room_categories rc'))return {rows:structuredClone(categories)};
    if(sql.includes('GROUP BY category_slug, floor_number'))return {rows:structuredClone(rooms)};
    if(sql.includes('FROM public.room_category_occupancy_rates'))return {rows:categories.flatMap(c=>Object.entries(c.occupancy_rates).map(([occupancy,amount])=>({category_slug:c.slug,occupancy,amount})))};
    if(sql.includes('WITH requested_range'))return {rows:structuredClone(rooms)};
    if(sql.includes('SELECT booking_context'))return {rows:contexts.has(values[1])?[{booking_context:structuredClone(contexts.get(values[1])),booking_context_expires_at:new Date(Date.now()+86400000)}]:[]};
    if(sql.includes('INSERT INTO ai_conversations')&&sql.includes('booking_context')){contexts.set(values[1],JSON.parse(values[2]));return {rows:[]};}
    if(sql.includes('SELECT author, content'))return {rows:history.slice(-20).toReversed()};
    throw Error('Unexpected SQL: '+sql.slice(0,70));
  });
  t.mock.method(OpenAI.Responses.prototype,'create',async request=>{
    calls.push(request);
    if(request.instructions===HOTEL_SCOPE_CLASSIFIER_PROMPT)return {status:'completed',output_text:'HOTEL'};
    if(request.instructions===REQUEST_PLAN_PROMPT)return {status:'completed',output_text:JSON.stringify({in_scope:true,requests:[]})};
    if(request.text?.format?.name==='hotel_booking_understanding')throw Error('Force literal recovery; no provider request');
    throw Error('Unexpected model response: grounded route required');
  });
  const id='feedback-sequence-'+channel;
  return {contexts,history,calls,state:()=>contexts.get(id)?.whatsapp_mvp,
    send:async message=>{
      history.push({author:'client',content:message});
      const result=await generateAiReply({channel,externalUserId:id,message,now:NOW});
      history.push({author:'assistant',content:result.reply});return result;
    }};
}

for(const channel of ['instagram','whatsapp','facebook'])test(`${channel}: conversación real completa conserva referencias, distribución y resumen`,async t=>{
  const f=setup(t,channel),results=[];
  for(const [index,message] of feedbackConversation.entries()) {
    const before=structuredClone(f.state());
    const calls=f.calls.length;
    const result=await f.send(message);results.push(result);
    assert.doesNotMatch(result.reply,/Actualmente no contamos con ese servicio|\/servicios/);
    if(index<2) {
      for(const c of categories)assert(result.reply.includes(c.name));
      assert.doesNotMatch(result.reply,/S\/|tarifa Full|\b20[0-5]\b/);
    }
    if(index===3||index===4) {
      assert.match(result.reply,/Familiar 1: 5 camas: 2 de 2 plazas y 3 de 1½ plazas/);
      assert.match(result.reply,/Familiar 2: 4 camas: 1 de 2 plazas, 2 de 1½ plazas y 1 de 1 plaza/);
      assert.doesNotMatch(result.reply,/https:|piso|vista|terraza/);
    }
    if(index===5)assert.match(result.reply,/no la convierte en privada/);
    if(index===6||index===8)assert.match(result.reply,/Matrimonial Ejecutiva.*1\.º piso.*140\.00.*280\.00/);
    if(index===7)assert.deepEqual(f.state(),before,'room information must not change the selected unit/preferences');
    if(index===9)assert.match(result.reply,/Triple[\s\S]*Familiar 1[\s\S]*Familiar 2/);
    if(index===10)assert.equal(f.state().category_slug,'familiar-2');
    if(index===11)assert.equal(result.mode,'commercial_review_offer');
    if(index===12)assert.equal(f.state().awaiting,'group_distribution');
    if(index===13) {
      assert.equal(result.mode,'commercial_review_offer');
      assert.equal(f.state().group_distribution,'Sin preferencia de distribución');
      assert.equal(f.state().group_pricing_basis,'per_person');
      assert.equal(f.calls.length,calls,'an unambiguous answer does not need re-interpretation');
    }
    if(index===14)assert.equal(f.state().total_guests,40);
    if(index===15) {
      assert.equal(result.mode,'global_reservation_summary');
      assert.match(result.reply,/40 adultos/);
      assert.match(result.reply,/14 de enero de 2027/);
      assert.match(result.reply,/16 de enero de 2027/);
      assert.deepEqual(f.state(),before,'summary cannot change or restart the request');
      assert.equal(f.calls.length,calls,'summary must read confirmed state without a classifier');
    }
  }
  assert.equal(results.length,16);
});

test('una referencia a camas nunca recupera categorías de un tema anterior o de un catálogo ambiguo',()=>{
  const message='¿Y qué diferencia hay entre sus camas?';
  assert.equal(resolveRoomComparison(message,categories,[]),null);
  assert.equal(resolveRoomComparison(message,categories,[{author:'assistant',content:'Familiar 1 y Familiar 2'},{author:'client',content:'¿Hay wifi?'},{author:'assistant',content:'Sí, hay wifi.'}]),null);
  assert.equal(resolveRoomComparison(message,categories,[{author:'assistant',content:categories.map(c=>c.name).join(', ')}]),null);
  assert.match(resolveRoomComparison(message,categories,[{author:'assistant',content:'Familiar 1: segundo piso. Familiar 2: cuarto piso.'}]),/Familiar 1 y Familiar 2/);
});

test('no tener preferencia es una respuesta completa aunque el intérprete intente volver a preguntar',()=>{
  const state={state:'collecting',awaiting:'group_distribution',total_guests:30,adults:30,children:0,pets:0,child_ages:[],check_in:'2027-01-14',check_out:'2027-01-16'};
  const context={whatsapp_mvp:state},snapshot=structuredClone(context);
  const result=handleGlobalReservationTurn({message:feedbackConversation[13],context,now:NOW,
    understanding:{intent:'unclear',fields:{group_pricing_basis:'per_person'},clarification_field:'preferences',clarification:'¿Cómo desean distribuir a las 30 personas?'}});
  assert.equal(result.mode,'commercial_review_offer');
  assert.equal(result.context.whatsapp_mvp.group_distribution,'Sin preferencia de distribución');
  assert.deepEqual(context,snapshot);
  assert.equal(groupDistributionUnderstanding('No tenemos preferencia. ¿Podría ser mañana?',state),null);
  assert.equal(groupDistributionUnderstanding('No tenemos preferencia',{state:'collecting'}),null);
});

test('resumen se limita a datos confirmados y no absorbe cambios ni otras preguntas',()=>{
  assert.deepEqual(staySummaryFields(feedbackConversation[15]),{guests:true,dates:true});
  for(const message of ['Ahora somos 40 personas','¿Cuántas personas somos y tienen wifi?','¿Cuántas personas caben en una familiar?','¿Para qué fechas hay disponibilidad?','Dime qué fechas son y haz mi tesis'])
    assert.equal(staySummaryFields(message),null,message);
  const reply=formatStaySummary({pending_proposal:{check_in:'2027-01-14',check_out:'2027-01-16'}},{guests:true,dates:true});
  assert.match(reply,/pendiente/);
  assert.doesNotMatch(reply,/40|2027|confirmada|reservada/);
});
