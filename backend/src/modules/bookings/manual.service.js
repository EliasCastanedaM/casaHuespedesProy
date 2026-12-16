
import {pool} from '../../config/db.js';
import {manualInput} from './manual.logic.js';
import {checkAvailabilityService,normalizeAvailabilityInput,searchAvailableRoomsService} from '../availability/availability.service.js';
import {categoryBedPlan} from '../rooms/guestComposition.js';
const conflict=message=>Object.assign(new Error(message),{statusCode:409});
export async function manualRooms(input,db=pool){
 const result=await searchAvailableRoomsService({check_in:input.check_in,check_out:input.check_out},db);
 return result.rooms.map(({id,room_number,room_type,floor_label,capacity})=>({id,room_number,room_type,floor_label,capacity}));
}
export async function createManualBooking(body,actor,db=pool){
 const x=manualInput(body);
 if(!actor?.id)throw Object.assign(new Error('Sesión requerida.'),{statusCode:401});
 const stay=normalizeAvailabilityInput({...x,guests_count:x.adults+x.children});
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  // Same locks as the public booking engine. Never write via a separate inventory.
  await client.query('SELECT pg_advisory_xact_lock(481517, hashtext($1))',[x.request_id]);
  const prior=(await client.query('SELECT id,booking_code,room_id,check_in::text,check_out::text,registration_method FROM bookings WHERE booking_intent_id=$1::uuid',[x.request_id])).rows[0];
  if(prior){
   if(prior.registration_method!=='manual'||Number(prior.room_id)!==x.room_id||String(prior.check_in).slice(0,10)!==stay.check_in||String(prior.check_out).slice(0,10)!==stay.check_out)throw conflict('Solicitud ya utilizada. Consulta las reservas.');
   await client.query('COMMIT');return prior;
  }
  await client.query('SELECT pg_advisory_xact_lock(481516, $1::integer)',[x.room_id]);
  const room=(await client.query("SELECT r.id,r.category_slug,rc.capacity,rc.bed_description FROM rooms r JOIN room_categories rc ON rc.slug=r.category_slug WHERE r.id=$1 AND r.status='active' AND rc.is_active",[x.room_id])).rows[0];
  if(!room)throw conflict('Habitación no activa.');
  const composition={adults:x.adults,children:x.children,child_ages:x.child_ages};
  const plan=categoryBedPlan(room,composition,{allowAssumedSharing:false});
  if(!plan.fits)throw conflict('La capacidad o las camas requieren revisión. Selecciona otra habitación.');
  const availability=await checkAvailabilityService({...stay,guests_count:plan.inventory_capacity_required},client);
  if(!availability.available)throw conflict('La habitación ya no está disponible.');
  const customer=(await client.query('INSERT INTO customers(full_name,phone) VALUES($1,$2) RETURNING id',[x.full_name,x.phone])).rows[0];
  const booking=(await client.query(`INSERT INTO bookings(customer_id,room_id,category_slug,check_in,check_out,guests_count,nights,total_amount,unit_price,status,source,special_requests,booking_intent_id,registration_method,external_reference,manual_received,manual_payment_method,guest_composition)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'confirmed',$10,$11,$12::uuid,'manual',$13,$14,$15,$16::jsonb)
  RETURNING id,room_id,check_in,check_out`,[customer.id,x.room_id,room.category_slug,stay.check_in,stay.check_out,stay.guests_count,stay.nights,x.total_amount,Math.round(x.total_amount/stay.nights*100)/100,x.source,x.special_requests,x.request_id,x.external_reference,x.received,x.payment_method,JSON.stringify(composition)])).rows[0];
  const code='CHP-'+String(booking.id).padStart(5,'0');
  await client.query('UPDATE bookings SET booking_code=$1 WHERE id=$2',[code,booking.id]);
  await client.query("INSERT INTO chp_booking_audit(booking_id,actor_id,action) VALUES($1,$2,'manual_create')",[booking.id,String(actor.id)]);
  await client.query('COMMIT');
  return {...booking,booking_code:code};
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
