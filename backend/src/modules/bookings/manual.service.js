
import {createHash} from 'node:crypto';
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
 const fingerprint=createHash('sha256').update(JSON.stringify(x)).digest('hex');
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  // Same locks as the public booking engine. Never write via a separate inventory.
  await client.query('SELECT pg_advisory_xact_lock(481517, hashtext($1))',[x.request_id]);
  const prior=(await client.query('SELECT id,booking_code,room_id,check_in::text,check_out::text,registration_method,manual_request_fingerprint FROM bookings WHERE booking_intent_id=$1::uuid',[x.request_id])).rows[0];
  if(prior){
   if(prior.registration_method!=='manual'||prior.manual_request_fingerprint!==fingerprint||Number(prior.room_id)!==x.room_id||String(prior.check_in).slice(0,10)!==stay.check_in||String(prior.check_out).slice(0,10)!==stay.check_out)throw conflict('Solicitud ya utilizada. Consulta las reservas.');
   await client.query('COMMIT');return prior;
  }
  if(x.interest_id){
   const lead=(await client.query("SELECT id,status,channel FROM availability_interests WHERE id=$1::bigint FOR UPDATE",[x.interest_id])).rows[0];
   if(!lead||!['new','in_attention','collecting'].includes(lead.status))throw conflict('Esta solicitud ya fue atendida o cerrada.');
   if(lead.channel!==x.source)throw conflict('El origen debe coincidir con el de la solicitud.');
  }
  await client.query('SELECT pg_advisory_xact_lock(481516, $1::integer)',[x.room_id]);
  const room=(await client.query("SELECT r.id,r.category_slug,rc.capacity,rc.bed_description FROM rooms r JOIN room_categories rc ON rc.slug=r.category_slug WHERE r.id=$1 AND r.status='active' AND rc.is_active",[x.room_id])).rows[0];
  if(!room)throw conflict('Habitación no activa.');
  const composition={adults:x.adults,children:x.children,child_ages:x.child_ages,young_children_share_bed:x.young_children_share_bed,family_bed_arrangement_confirmed:x.family_bed_arrangement_confirmed};
  const plan=categoryBedPlan(room,composition,{allowAssumedSharing:false});
  if(!plan.fits)throw conflict('La capacidad o las camas requieren revisión. Selecciona otra habitación.');
  const availability=await checkAvailabilityService({...stay,guests_count:plan.inventory_capacity_required},client);
  if(!availability.available)throw conflict('La habitación ya no está disponible.');
  const customer=(await client.query('INSERT INTO customers(full_name,phone) VALUES($1,$2) RETURNING id',[x.full_name,x.phone])).rows[0];
  const booking=(await client.query(`INSERT INTO bookings(customer_id,room_id,category_slug,check_in,check_out,guests_count,nights,total_amount,unit_price,status,source,special_requests,booking_intent_id,registration_method,external_reference,manual_received,manual_payment_method,guest_composition,availability_interest_id,manual_request_fingerprint)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'confirmed',$10,$11,$12::uuid,'manual',$13,$14,$15,$16::jsonb,$17::bigint,$18)
  RETURNING id,room_id,check_in,check_out`,[customer.id,x.room_id,room.category_slug,stay.check_in,stay.check_out,stay.guests_count,stay.nights,x.total_amount,Math.round(x.total_amount/stay.nights*100)/100,x.source,x.special_requests,x.request_id,x.external_reference,x.received,x.payment_method,JSON.stringify(composition),x.interest_id,fingerprint])).rows[0];
  const code='CHP-'+String(booking.id).padStart(5,'0');
  await client.query('UPDATE bookings SET booking_code=$1 WHERE id=$2',[code,booking.id]);
  await client.query("INSERT INTO chp_booking_audit(booking_id,actor_id,action) VALUES($1,$2,'manual_create')",[booking.id,String(actor.id)]);
  if(x.interest_id)await client.query("UPDATE availability_interests SET status='converted',notify_status=CASE WHEN notify_status='pending' THEN 'cancelled' ELSE notify_status END,updated_at=now() WHERE id=$1::bigint",[x.interest_id]);
  await client.query('COMMIT');
  return {...booking,booking_code:code};
 }catch(error){await client.query('ROLLBACK');if(['23P01','23505'].includes(error.code))throw conflict('La habitación o referencia ya está registrada. Revisa el calendario.');throw error;}finally{client.release();}
}

const activeStates=['pending','pending_payment','payment_reported','confirmed'];
const invalid=message=>Object.assign(new Error(message),{statusCode:400});
export async function listOperationalBookings({start,end},db=pool){
 const stay=normalizeAvailabilityInput({check_in:start,check_out:end});
 const result=await db.query(`SELECT b.id,b.booking_code,b.room_id,r.room_number,b.check_in::text,b.check_out::text,b.status,b.source,b.registration_method,b.total_amount,b.manual_received,b.manual_payment_method,b.external_reference,b.guests_count,b.guest_composition,b.updated_at::text,c.full_name AS customer_name
 FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN customers c ON c.id=b.customer_id
 WHERE b.check_in < $2::date AND b.check_out >= $1::date
 ORDER BY b.check_in,b.id`,[stay.check_in,stay.check_out]);
 return result.rows;
}
export async function changeManualBooking(id,body,actor,db=pool){
 if(!actor?.id)throw Object.assign(new Error('Sesión requerida.'),{statusCode:401});
 if(!/^[1-9][0-9]{0,9}$/.test(String(id)))throw invalid('Reserva inválida.');
 const action=body.action;
 if(!['cancel','move','payment'].includes(action)||typeof body.version!=='string'||!body.version)throw invalid('Operación inválida. Actualiza la lista.');
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  const old=(await client.query('SELECT *,updated_at::text AS version,check_in::text AS arrival,check_out::text AS departure FROM bookings WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!old||old.registration_method!=='manual'||old.status!=='confirmed')throw conflict('Solo se pueden editar reservas manuales confirmadas.');
  if(old.version!==body.version)throw conflict('La reserva cambió. Actualiza antes de continuar.');
  const newRoom=action==='move'?Number(body.room_id):Number(old.room_id);
  if(!Number.isInteger(newRoom)||newRoom<1)throw invalid('Habitación inválida.');
  for(const room of [...new Set([Number(old.room_id),newRoom])].sort((a,b)=>a-b))await client.query('SELECT pg_advisory_xact_lock(481516,$1::integer)',[room]);
  if(action==='cancel'){
   await client.query("UPDATE bookings SET status='cancelled',updated_at=clock_timestamp() WHERE id=$1",[id]);
  }else if(action==='payment'){
   const received=Number(body.received),method=String(body.payment_method??'').trim().slice(0,50);
   if(body.received===''||body.received==null||!Number.isFinite(received)||received<Number(old.manual_received??0)||received>Number(old.total_amount)||(received>0&&!method))throw invalid('Revisa el importe recibido. No se reducen pagos desde esta pantalla.');
   await client.query('UPDATE bookings SET manual_received=$2,manual_payment_method=$3,updated_at=clock_timestamp() WHERE id=$1',[id,Math.round(received*100)/100,method||null]);
  }else{
   const stay=normalizeAvailabilityInput({check_in:body.check_in,check_out:body.check_out,room_id:newRoom});
   const room=(await client.query("SELECT r.id,r.category_slug,rc.capacity,rc.bed_description FROM rooms r JOIN room_categories rc ON rc.slug=r.category_slug WHERE r.id=$1 AND r.status='active' AND rc.is_active",[newRoom])).rows[0];
   if(!room||!old.guest_composition||!categoryBedPlan(room,old.guest_composition,{allowAssumedSharing:false}).fits)throw conflict('La habitación no admite a los huéspedes registrados.');
   const overlap=(await client.query(`SELECT 1 FROM bookings WHERE id<>$1 AND room_id=$2 AND status=ANY($5::varchar[]) AND check_in<$4::date AND check_out>$3::date
   UNION ALL SELECT 1 FROM blocked_slots WHERE (room_id=$2 OR room_id IS NULL) AND block_type='day' AND blocked_date >= $3::date AND blocked_date < $4::date LIMIT 1`,[id,newRoom,stay.check_in,stay.check_out,activeStates])).rows.length;
   if(overlap)throw conflict('La habitación está ocupada o bloqueada en esas fechas.');
   const amount=Number(body.total_amount);
   if(body.total_amount===''||body.total_amount==null||!Number.isFinite(amount)||amount<=0||amount>1000000||amount<Number(old.manual_received??0))throw invalid('Confirma un importe total válido, no inferior al adelanto.');
   await client.query('UPDATE bookings SET room_id=$2,category_slug=$3,check_in=$4,check_out=$5,nights=$6,total_amount=$7,unit_price=$8,updated_at=clock_timestamp() WHERE id=$1',[id,newRoom,room.category_slug,stay.check_in,stay.check_out,stay.nights,Math.round(amount*100)/100,Math.round(amount/stay.nights*100)/100]);
  }
  await client.query('INSERT INTO chp_booking_audit(booking_id,actor_id,action) VALUES($1,$2,$3)',[id,String(actor.id),'manual_'+action]);
  await client.query('COMMIT');return {id,action};
 }catch(e){await client.query('ROLLBACK');if(e.code==='23P01')throw conflict('La habitación ya no está disponible.');throw e;}finally{client.release();}
}
