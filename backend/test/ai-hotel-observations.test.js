import test from 'node:test';
import assert from 'node:assert/strict';
import OpenAI from 'openai';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { generateAiReply } from '../src/modules/ai/ai.service.js';
import { collectRoomPreferences, roomPreferenceMatch, roomFeatures } from '../src/modules/rooms/roomPreferences.js';
import { isRoomLocationInquiry, formatRoomLocationReply } from '../src/modules/ai/ai.room-location.js';
import { selectOccupancyQuote, formatOccupancyQuote } from '../src/modules/ai/ai.occupancy-pricing.js';
import { handleGlobalReservationTurn, formatGlobalHandoffSummary, prepareGlobalReservation } from '../src/modules/ai/ai.reservation.js';
import { validateBookingUnderstanding, applyBookingUnderstanding } from '../src/modules/ai/ai.booking-understanding.js';
import { HOTEL_SCOPE_CLASSIFIER_PROMPT } from '../src/modules/ai/ai.scope.js';
import { collectCommercialRequests, commercialReviewOffer } from '../src/modules/ai/ai.commercial-requests.js';
import { REQUEST_PLAN_PROMPT } from '../src/modules/ai/ai.requests.js';

const NOW = new Date('2026-12-02T02:00:00Z');
const stay = extra => ({state:'collecting',language:'es',check_in:'2027-01-10',check_out:'2027-01-12',adults:2,children:0,child_ages:[],pets:0,total_guests:2,...extra});
const categories = [
  ['matrimonial','Matrimonial Estándar',2,'1 cama de 2 plazas',[100,120]],
  ['matrimonial-ejecutiva','Matrimonial Ejecutiva',2,'1 cama de 2 plazas',[120,140]],
  ['doble','Doble - 2 Camas',2,'2 camas de 1½ plazas',[120,140]],
  ['triple','Triple - 3 Camas',3,'3 camas de 1½ plazas',[170,190,210]],
  ['familiar','Familiar 1',5,'2 camas de 2 plazas + 3 camas de 1½ plazas',[170,190,210,230,250]],
  ['familiar-2','Familiar 2',5,'1 cama de 2 plazas + 2 camas de 1½ plazas + 1 cama de 1 plaza',[170,190,210,230,250]],
].map(([slug,name,capacity,bed_description,rates])=>({slug,name,capacity,bed_description,is_active:true,price_per_night:rates.at(-1),occupancy_rates:Object.fromEntries(rates.map((r,i)=>[i+1,r]))}));
const rooms = [
  {id:205,room_number:'205',floor_number:2,category_slug:'matrimonial',view_type:'Vista interior'},
  {id:101,room_number:'101',floor_number:1,category_slug:'matrimonial-ejecutiva',view_type:'Vista interior'},
  {id:505,room_number:'505',floor_number:5,category_slug:'matrimonial-ejecutiva',view_type:'Vista al mar desde segunda fila'},
  {id:201,room_number:'201',floor_number:2,category_slug:'doble',view_type:'Vista interior'},
  {id:407,room_number:'407',floor_number:2,category_slug:'triple',view_type:'Vista interior'},
  {id:203,room_number:'203',floor_number:2,category_slug:'familiar',view_type:'Vista interior'},
  {id:405,room_number:'405',floor_number:4,category_slug:'familiar-2',view_type:'Acceso directo a terraza y vista al mar'},
].map(r=>({...r,availability_status:'available'}));
const inventory = rooms.map(r=>({...r,room_count:1}));
const catalog = units => categories.map(c=>({...c,available_rooms:units.filter(r=>r.category_slug===c.slug)}));

test('pisos se consultan sin elegir categoría, revelar unidades o prometer disponibilidad',()=>{
  const first = formatRoomLocationReply(categories,inventory,'¿Tienen habitaciones en primer piso?');
  assert.match(first,/Matrimonial Ejecutiva: 1\.º piso; 1 habitación/);
  assert.doesNotMatch(first,/Estándar|Familiar|101|505|S\//);
  assert.match(first,/disponibilidad.*verificarse/);
  const family = formatRoomLocationReply(categories,inventory,'¿En qué piso están las habitaciones familiares?');
  assert.match(family,/Familiar 1: 2\.º piso; vista interior/);
  assert.match(family,/Familiar 2: 4\.º piso; acceso directo a la terraza compartida; vista al mar/);
  assert.match(family,/no la convierte en privada/);
  assert.doesNotMatch(family,/203|405|S\//);
  assert.match(formatRoomLocationReply(categories,[],'¿En qué piso está Familiar 1?'),/piso por confirmar/);
  const comparison=formatRoomLocationReply(categories,inventory,'Compara Familiar 1 en segundo piso y Familiar 2 en cuarto piso');
  assert.match(comparison,/Familiar 1: 2\.º piso/);
  assert.match(comparison,/Familiar 2: 4\.º piso/);
});

test('terraza compartida se distingue de una ubicación de habitación y de una preferencia',()=>{
  assert.equal(isRoomLocationInquiry('¿La terraza de Familiar 2 es privada?'),true);
  assert.equal(isRoomLocationInquiry('¿Dónde está la Familiar 1?'),true);
  assert.equal(isRoomLocationInquiry('Quiero reservar una habitación en primer piso'),false);
  assert.equal(isRoomLocationInquiry('¿Quisiera una habitación en primer piso?'),false);
  assert.deepEqual(collectRoomPreferences('¿En qué piso está Familiar 1?'),{});
  assert.equal(collectRoomPreferences('Quiero una habitación en el primer piso').floor,1);
  assert.equal(collectRoomPreferences('Prefiero el 4.º piso').floor,4);
  assert.deepEqual(collectRoomPreferences('Cualquier piso',{floor:1}),{});
  assert.deepEqual(collectRoomPreferences('No quiero el primer piso',{floor:1}),{});
  assert.equal(collectRoomPreferences('Ya no quiero el primer piso, prefiero el segundo piso',{floor:1}).floor,2);
  assert.equal(collectRoomPreferences('Quiero una habitación sin mascotas en primer piso').floor,1);
  assert.deepEqual(collectRoomPreferences('Compara el segundo piso y cuarto piso'),{});
});

test('el piso se valida contra la unidad física, nunca contra su número',()=>{
  assert.equal(roomFeatures(rooms.find(r=>r.id===407)).floor,2);
  assert.equal(roomPreferenceMatch(rooms.find(r=>r.id===407),{floor:4}),false);
  assert.equal(roomPreferenceMatch({room_number:'101'},{floor:1}),false);
  assert.equal(roomPreferenceMatch({floor_label:'Piso 1'},{floor:1}),true);
  assert.equal(roomPreferenceMatch({floor_number:1,view_type:'Vista interior'},{floor:1,view:'sea'}),false);
});

test('una pareja en primer piso recibe la Ejecutiva disponible, sin alterar sus tarifas',()=>{
  const before=structuredClone(categories);
  const {quote,alternatives}=selectOccupancyQuote(catalog(rooms),stay({room_preferences:{floor:1}}));
  assert.equal(quote.category_slug,'matrimonial-ejecutiva');
  assert.equal(quote.internal_assignment.room_id,101);
  assert.equal(quote.total_nightly_amount,140);
  assert.equal(quote.preference_fallback,false);
  assert.equal(alternatives.length,0);
  assert.match(formatOccupancyQuote(quote),/1\.º piso/);
  assert.deepEqual(categories,before);
  const fourth=selectOccupancyQuote(catalog(rooms),stay({room_preferences:{floor:4}})).quote;
  assert.equal(fourth.category_slug,'familiar-2');
  assert.equal(fourth.preference_fallback,false);
});

test('sin primer piso disponible se identifica otro piso como alternativa, sin fingir cumplimiento',()=>{
  const quote=selectOccupancyQuote(catalog(rooms.filter(r=>r.id!==101)),stay({room_preferences:{floor:1}})).quote;
  assert.equal(quote.preference_fallback,true);
  assert.equal(quote.requested_room_preferences.floor,1);
  assert.equal(quote.room_preferences.floor,2);
  assert.match(formatOccupancyQuote(quote),/1\.º piso.*no figura disponible.*alternativa.*2\.º piso/);
  const unknown=selectOccupancyQuote(catalog(rooms.map(r=>({...r,floor_number:null}))),stay({room_preferences:{floor:1}}));
  assert.equal(unknown.quote,null);
});

test('parejas pueden elegir familiar o pedir mayor capacidad con las tarifas existentes',()=>{
  const chosen=selectOccupancyQuote(catalog(rooms),stay({category_slug:'familiar'}),{explicitCategory:true}).quote;
  assert.equal(chosen.category_slug,'familiar');
  assert.equal(chosen.total_nightly_amount,190);
  const larger=selectOccupancyQuote(catalog(rooms),stay({larger_category:true}));
  assert.equal(larger.quote.category_slug,'triple');
  assert(larger.alternatives.every(q=>q.capacity>2));
  const text=formatOccupancyQuote(larger.quote,'es',{alternatives:larger.alternatives});
  assert.match(text,/mayor capacidad.*no tenemos medidas confirmadas/);
  assert.doesNotMatch(text,/\d+\s*m[²2]|descuento|precio intermedio/);
});

for (const total of [30,35,40]) test(`grupo de ${total}: conserva cantidad, distribución y cotización manual`,()=>{
  let context={};
  const first=handleGlobalReservationTurn({message:`Quiero reservar del 10/01/2027 al 12/01/2027 para ${total} adultos sin niños ni mascotas`,context,categories,now:NOW});
  assert.equal(first.context.whatsapp_mvp.total_guests,total);
  assert.equal(first.context.whatsapp_mvp.adults,total);
  assert.equal(first.context.whatsapp_mvp.awaiting,'group_distribution');
  assert.equal(first.action,undefined);
  const second=handleGlobalReservationTurn({message:'Sin preferencia, cotización por persona',context:first.context,categories,now:NOW});
  const state=second.context.whatsapp_mvp;
  assert.equal(state.group_distribution,'Sin preferencia de distribución');
  assert.equal(state.group_pricing_basis,'per_person');
  assert.equal(second.mode,'commercial_review_offer');
  assert.equal(state.pricing_quote,undefined);
  assert.equal(state.guest_reservation_consent,undefined);
  assert.match(second.reply,new RegExp(`${total} personas`));
  assert.doesNotMatch(second.reply,/S\//);
  const summary=formatGlobalHandoffSummary(state);
  assert.match(summary,new RegExp(`Huéspedes totales: ${total}`));
  assert.match(summary,/por persona/);
  assert.throws(()=>prepareGlobalReservation({context:{...second.context,whatsapp_mvp:{...state,state:"handoff"}},category:categories[4],totalAmount:1}),/grupos|grupo/i);
  const yes=handleGlobalReservationTurn({message:'Sí quiero',context:second.context,categories,now:NOW});
  assert.equal(yes.action,'request_staff_review');
});

test('cuarenta y treinta y cinco en palabras no se confunden con 30 ni con cantidades de camas',()=>{
  for(const [word,total] of [['cuarenta',40],['treinta y cinco',35]]) {
    const progress=handleGlobalReservationTurn({message:`Quiero reservar para ${word} adultos sin niños ni mascotas`,categories,now:NOW});
    assert.equal(progress.context.whatsapp_mvp.adults,total);
    assert.equal(progress.context.whatsapp_mvp.total_guests,total);
  }
});

test('intérprete acepta 40 personas y piso, pero no importes, capacidad inventada ni distribución sin evidencia',()=>{
  const message='Quiero reservar para 40 adultos en primer piso';
  const raw=updates=>({intent:'details',updates:updates.map(([field,value])=>({field,value,evidence:message})),clarification:null});
  const parsed=validateBookingUnderstanding(raw([['adults',40],['floor',1]]),message);
  assert.equal(parsed.fields.adults,40);
  assert.equal(applyBookingUnderstanding({},parsed.fields).room_preferences.floor,1);
  for(const fields of [[['adults',101]],[['floor',0]],[['floor',1.5]],[['total_amount',1]],[['group_distribution','10 habitaciones triples']]])
    assert.equal(validateBookingUnderstanding(raw(fields),message),null);
});

test('precio especial se registra para aprobación y nunca se calcula como descuento',()=>{
  const initial={whatsapp_mvp:stay()};
  const result=handleGlobalReservationTurn({message:'Quiero Familiar 2 con un precio intermedio para la pareja',context:initial,categories,now:NOW});
  assert.equal(result.context.whatsapp_mvp.category_slug,'familiar-2');
  assert.equal(result.context.whatsapp_mvp.special_rate_requested,true);
  assert.equal(result.mode,'commercial_review_offer');
  assert.equal(result.action,undefined);
  assert.equal(result.context.whatsapp_mvp.pricing_quote,undefined);
  assert.match(result.reply,/debe aprobarlo nuestro equipo/);
  assert.match(formatGlobalHandoffSummary(result.context.whatsapp_mvp),/sin descuento autorizado/);
});

test('las aclaraciones y la revisión comercial conservan los idiomas del asesor',()=>{
  for (const [language,word] of [['en',/shared/],['pt',/compartilhado/],['fr',/partagée/]]) {
    assert.match(formatRoomLocationReply(categories,inventory,'¿La terraza de Familiar 2 es privada?',language),word);
    assert.doesNotMatch(commercialReviewOffer({total_guests:40},language),/nuestro equipo|personas/);
  }
  for(const reply of ['No preference','Sem preferência','Pas de préférence'])
    assert.equal(collectCommercialRequests(reply,{total_guests:40}).group_distribution,'Sin preferencia de distribución');
});

function setup(t,channel) {
  const saved=new Map(), units=structuredClone(rooms);
  const key=env.openai.apiKey;env.openai.apiKey='synthetic-offline-only';t.after(()=>{env.openai.apiKey=key;});
  t.mock.method(pool,'connect',async()=>{throw Error('No transactional operations allowed');});
  t.mock.method(pool,'query',async(sql,values=[])=>{
    assert.doesNotMatch(sql,/INSERT INTO (?:public\.)?(?:bookings|payments|customers)\b/i);
    if(sql.includes('FROM room_categories rc'))return {rows:structuredClone(categories)};
    if(sql.includes('FROM rooms')&&sql.includes('GROUP BY category_slug, floor_number'))return {rows:units.map(r=>({...r,room_count:1}))};
    if(sql.includes('FROM public.room_category_occupancy_rates'))return {rows:categories.flatMap(c=>Object.entries(c.occupancy_rates).map(([occupancy,amount])=>({category_slug:c.slug,occupancy,amount})))};
    if(sql.includes('WITH requested_range'))return {rows:units.filter(r=>r.availability_status==='available')};
    if(sql.includes('SELECT booking_context'))return {rows:saved.has(values[1])?[{booking_context:saved.get(values[1]),booking_context_expires_at:new Date(Date.now()+86400000)}]:[]};
    if(sql.includes('INSERT INTO ai_conversations')&&sql.includes('booking_context')){saved.set(values[1],JSON.parse(values[2]));return {rows:[]};}
    if(sql.includes('SELECT author, content'))return {rows:[]};
    throw Error('Unexpected SQL: '+sql.slice(0,70));
  });
  t.mock.method(OpenAI.Responses.prototype,'create',async request=>{
    if(request.instructions===HOTEL_SCOPE_CLASSIFIER_PROMPT) {
      assert.match(JSON.parse(request.input).mensaje_actual,/Familiar 2/);
      return {status:'completed',output_text:'HOTEL'};
    }
    if(request.instructions===REQUEST_PLAN_PROMPT)return {status:'completed',output_text:JSON.stringify({in_scope:true,requests:[]})};
    if(request.text?.format?.name==='hotel_booking_understanding')throw Error('Exercise literal recovery without a model');
    throw Error('Unexpected model call; deterministic response required');
  });
  const id='observations-'+channel;
  return {saved,units,id,send:message=>generateAiReply({channel,externalUserId:id,message,now:NOW}),state:()=>saved.get(id)?.whatsapp_mvp};
}

for(const channel of ['whatsapp','instagram','facebook']) {
  test(`${channel}: pisos y familiares se responden sin cambiar la reserva`,async t=>{
    const f=setup(t,channel);
    await f.send('Quiero reservar del 10/01/2027 al 12/01/2027 para 2 adultos sin niños ni mascotas en primer piso');
    assert.equal(f.state().pricing_quote.internal_assignment.room_id,101);
    const before=structuredClone(f.state());
    const info=await f.send('¿En qué piso están las habitaciones familiares?');
    assert.equal(info.mode,'room_location_information');
    assert.match(info.reply,/Familiar 1: 2\.º piso/);
    assert.match(info.reply,/Familiar 2: 4\.º piso/);
    assert.deepEqual(f.state(),before);
    const terrace=await f.send('¿La terraza de Familiar 2 es privada?');
    assert.match(terrace.reply,/compartida.*\n|compartida/);
    assert.match(terrace.reply,/no la convierte en privada/);
    assert.doesNotMatch(terrace.reply,/no contamos con ese servicio|Ver servicios|405/);
    assert.deepEqual(f.state(),before);
  });
  test(`${channel}: grupo de 40 queda para revisión humana con los datos completos`,async t=>{
    const f=setup(t,channel);
    await f.send('Quiero reservar del 10/01/2027 al 12/01/2027 para 40 adultos sin niños ni mascotas');
    assert.equal(f.state().total_guests,40);
    assert.equal(f.state().awaiting,'group_distribution');
    const offered=await f.send('Preferimos 10 habitaciones triples y 5 dobles, cotización por categoría');
    assert.equal(offered.mode,'commercial_review_offer');
    assert.equal(f.state().group_pricing_basis,'per_category');
    assert.match(f.state().group_distribution,/10 habitaciones triples y 5 dobles/);
    assert.equal(f.state().pricing_quote,undefined);
    assert.equal(f.state().guest_reservation_consent,undefined);
    await f.send('Sí quiero');
    assert.equal(f.state().state,'handoff');
    assert.equal(f.state().total_guests,40);
    assert.match(formatGlobalHandoffSummary(f.state()),/10 habitaciones triples y 5 dobles/);
  });
  test(`${channel}: pedir categoría mayor o precio especial después de cotizar no pierde condiciones`,async t=>{
    const f=setup(t,channel);
    await f.send('Quiero reservar del 10/01/2027 al 12/01/2027 para 2 adultos sin niños ni mascotas');
    const larger=await f.send('Quiero una habitación más grande');
    assert.equal(larger.mode,'occupancy_quote');
    assert.equal(f.state().larger_category,true);
    assert.equal(f.state().pricing_quote.category_slug,'triple');
    assert.match(larger.reply,/no tenemos medidas confirmadas/);
    const special=await f.send('Quiero Familiar 2 con precio intermedio');
    assert.equal(special.mode,'commercial_review_offer');
    assert.equal(f.state().category_slug,'familiar-2');
    assert.equal(f.state().special_rate_requested,true);
    assert.equal(f.state().pricing_quote,undefined);
    assert.equal(f.state().guest_reservation_consent,undefined);
    assert.doesNotMatch(special.reply,/S\//);
    assert.equal(f.state().category_selection_pending,false);
    await f.send('Sí quiero');
    assert.equal(f.state().state,'handoff');
    assert.equal(f.state().special_rate_requested,true);
    assert.equal(f.state().pricing_quote,undefined);
  });
  test(`${channel}: una elección con cambio de piso conserva ambas condiciones`,async t=>{
    const f=setup(t,channel);
    await f.send('Quiero reservar del 10/01/2027 al 12/01/2027 para 2 adultos sin niños ni mascotas');
    const changed=await f.send('Prefiero Matrimonial Ejecutiva en el primer piso');
    assert.equal(changed.mode,'occupancy_quote');
    assert.equal(f.state().room_preferences.floor,1);
    assert.equal(f.state().pricing_quote.internal_assignment.room_id,101);
    assert.match(changed.reply,/1\.º piso/);
  });
}
