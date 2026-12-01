import './helpers/booking-fixture-clock.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleGlobalReservationTurn } from '../src/modules/ai/ai.reservation.js';

const draft={state:'quoted',language:'es',check_in:'2027-01-19',check_out:'2027-01-20',adults:2,children:2,child_ages:[8,3],pets:0,
  category_slug:'doble',reservation_offer:{version:1,requires_quote:true},pricing_quote:{category_slug:'doble',total_amount:160},
  pending_quote_choice:{kind:'select',category_slug:'familiar'},staff_confirmation:{approved:true}};

test('la secuencia real de despedida pausa el borrador sin volver a cotizar ni pedir cambios',()=>{
  let context={whatsapp_mvp:structuredClone(draft)};
  for(const message of ['Gracias lo pensaré','No está bien por ahora','Nada estoy bien']) {
    const result=handleGlobalReservationTurn({message,context,understanding:{intent:'unclear',fields:{},clarification_field:'preferences'}});
    assert.equal(result.mode,'conversation_paused');
    assert.equal(result.action,undefined);
    assert.doesNotMatch(result.reply,/\?|cambiar|S\/|reservar esta/i);
    context=result.context;
    assert.equal(context.whatsapp_mvp.state,'browsing');
    assert.equal(context.whatsapp_mvp.conversation_paused,true);
    assert.equal(context.whatsapp_mvp.reservation_offer,undefined);
    assert.equal(context.whatsapp_mvp.pending_quote_choice,undefined);
    assert.equal(context.whatsapp_mvp.staff_confirmation,undefined);
    assert.equal(context.whatsapp_mvp.awaiting,undefined);
    assert.equal(context.whatsapp_mvp.check_in,draft.check_in);
    assert.deepEqual(context.whatsapp_mvp.child_ages,[8,3]);
    assert.deepEqual(context.whatsapp_mvp.pricing_quote,draft.pricing_quote);
  }
});

test('pausar no cancela una reserva registrada ni revoca la revisión humana solicitada',()=>{
  for(const state of ['booked','confirmed','payment_reported','handoff']) {
    const context={whatsapp_mvp:{...draft,state,booking:{id:7},guest_reservation_consent:{confirmed:true}}};
    const result=handleGlobalReservationTurn({message:'Gracias lo pensaré',context});
    assert.equal(result.action,undefined);
    assert.deepEqual(result.context,context);
  }
});

test('agradecer no oculta preguntas ni nuevas instrucciones de reserva',()=>{
  for(const message of ['Gracias, quiero reservar del 19 al 20 de enero',
    'Gracias, ¿tienen desayuno?','No, cambia las fechas al 21 de enero','Nada de mascotas, somos dos adultos']) {
    const result=handleGlobalReservationTurn({message,context:{whatsapp_mvp:{...draft,pending_quote_choice:undefined}}});
    assert.notEqual(result.mode,'conversation_paused',message);
  }
});

test('rechazar una alternativa con no gracias conserva la pregunta de elección pendiente',()=>{
  const context={whatsapp_mvp:{...draft,pending_quote_choice:{kind:'cheaper',category_slug:'familiar'}}};
  const result=handleGlobalReservationTurn({message:'No gracias',context});
  assert.notEqual(result.mode,'conversation_paused');
});

test('una petición explícita puede retomar el borrador pausado sin perder sus datos',()=>{
  const paused=handleGlobalReservationTurn({message:'Lo pensaré',context:{whatsapp_mvp:{...draft,pending_quote_choice:undefined}}});
  const resumed=handleGlobalReservationTurn({message:'Quiero continuar con la reserva',context:paused.context,
    now:new Date('2026-12-01T23:00:00Z'),understanding:{intent:'continue',fields:{}},
    categories:[{slug:'doble',name:'Doble - 2 Camas',capacity:2,bed_description:'2 camas de 1½ plazas',occupancy_rates:{1:120,2:140}}]});
  assert.equal(resumed.action,'calculate_quote');
  assert.equal(resumed.context.whatsapp_mvp.conversation_paused,undefined);
  assert.equal(resumed.context.whatsapp_mvp.adults,2);
  const undecided=handleGlobalReservationTurn({message:'Lo pensaré',context:{whatsapp_mvp:{...draft,pending_quote_choice:undefined,category_selection_pending:true}}});
  assert.equal(undecided.context.whatsapp_mvp.category_slug,undefined);
  assert.deepEqual(undecided.context.whatsapp_mvp.pricing_quote,draft.pricing_quote);
  const resumedList=handleGlobalReservationTurn({message:'Quiero continuar con la reserva',context:undecided.context,
    now:new Date('2026-12-01T23:00:00Z'),understanding:{intent:'continue',fields:{}},
    categories:[{slug:'doble',name:'Doble - 2 Camas',capacity:2,bed_description:'2 camas de 1½ plazas',occupancy_rates:{1:120,2:140}}]});
  assert.equal(resumedList.action,'calculate_quote');
  assert.equal(resumedList.explicitCategory,false);
});
