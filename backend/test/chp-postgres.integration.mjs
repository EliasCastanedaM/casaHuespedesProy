
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {createManualBooking,changeManualBooking,listOperationalBookings} from '../src/modules/bookings/manual.service.js';
import {checkAvailabilityService} from '../src/modules/availability/availability.service.js';
// Explicit loopback-only guard: never accept an arbitrary DATABASE_URL.
if(process.env.CHP_ISOLATED_PG!=='1')throw Error('Isolated CI only');
const db=new pg.Pool({host:'127.0.0.1',port:5432,database:'chp_isolated',user:'postgres',password:'isolated-test'});
const actor={id:1};
const form=(overrides={})=>({source:'presencial',full_name:'Synthetic guest',room_id:1,adults:2,children:0,request_id:randomUUID(),total_amount:240,received:0,check_in:'2027-01-10',check_out:'2027-01-12',...overrides});
test('real PostgreSQL manual concurrency, idempotency, cancellation, conversion and exclusion',async()=>{
 try{
 const a=form(),b=form();
 const result=await Promise.allSettled([createManualBooking(a,actor,db),createManualBooking(b,actor,db)]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(result.filter(x=>x.status==='rejected'&&x.reason.statusCode===409).length,1);
 const winner=result.findIndex(x=>x.status==='fulfilled'),created=result[winner].value;
 const original=winner===0?a:b;
 assert.equal((await createManualBooking(original,actor,db)).id,created.id);
 await assert.rejects(()=>createManualBooking({...original,total_amount:300},actor,db),e=>e.statusCode===409);
 assert.equal((await checkAvailabilityService({room_id:1,check_in:a.check_in,check_out:a.check_out,guests_count:2},db)).available,false);
 const customer=(await db.query('SELECT id FROM customers LIMIT 1')).rows[0].id;
 await assert.rejects(()=>db.query("INSERT INTO bookings(customer_id,room_id,check_in,check_out,status) VALUES($1,1,'2027-01-11','2027-01-13','confirmed')",[customer]),e=>e.code==='23P01');
 const adjacent=await createManualBooking(form({check_in:'2027-01-12',check_out:'2027-01-13'}),actor,db);
 assert.ok(adjacent.id);
 const row=(await listOperationalBookings({start:'2027-01-10',end:'2027-01-15'},db)).find(x=>x.id===created.id);
 await changeManualBooking(created.id,{action:'move',version:row.updated_at,room_id:2,check_in:a.check_in,check_out:a.check_out,total_amount:240},actor,db);
 const moved=(await listOperationalBookings({start:'2027-01-10',end:'2027-01-15'},db)).find(x=>x.id===created.id);
 assert.equal(moved.room_id,2);
 assert.equal((await checkAvailabilityService({room_id:1,check_in:a.check_in,check_out:a.check_out},db)).available,true);
 await changeManualBooking(created.id,{action:'cancel',version:moved.updated_at},actor,db);
 assert.equal((await checkAvailabilityService({room_id:2,check_in:a.check_in,check_out:a.check_out},db)).available,true);
 const lead=form({source:'whatsapp',interest_id:'1',room_id:2});
 const converted=await createManualBooking(lead,actor,db);assert.ok(converted.id);
 assert.equal((await db.query('SELECT status FROM availability_interests WHERE id=1')).rows[0].status,'converted');
 await assert.rejects(()=>createManualBooking({...lead,request_id:randomUUID()},actor,db),e=>e.statusCode===409);
 }finally{await db.end();}
});
