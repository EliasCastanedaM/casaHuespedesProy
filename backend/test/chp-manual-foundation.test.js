
import test from 'node:test';
import assert from 'node:assert/strict';
import {manualInput} from '../src/modules/bookings/manual.logic.js';
import {defineConnector,pullOccupancy,mockConnector} from '../src/modules/integrations/connector.interface.js';
const input={source:'presencial',full_name:'Huésped de prueba',room_id:1,adults:2,children:0,request_id:'12345678-1234-4234-8234-123456789abc',total_amount:240,received:0};
test('manual reservation does not invent phone or email',()=>{const x=manualInput(input);assert.equal(x.phone,null);assert.equal(x.total_amount,240);assert.equal(x.source,'presencial');});
test('rejects invalid guest ages and payment',()=>{assert.throws(()=>manualInput({...input,children:1}));assert.throws(()=>manualInput({...input,received:241}));assert.throws(()=>manualInput({...input,source:'invalid'}));});
test('connector capabilities are explicit',async()=>{assert.throws(()=>defineConnector({id:'bad',capabilities:['importOccupancy']}));assert.deepEqual(await pullOccupancy(defineConnector({id:'none'}),{}),{supported:false,events:[]});});
test('mock connector is isolated and failure propagates',async()=>{const x=mockConnector([{uid:'demo'}]);const result=await pullOccupancy(x,{});assert.deepEqual(result.events,[{uid:'demo'}]);await assert.rejects(()=>pullOccupancy(defineConnector({id:'failed',capabilities:['importOccupancy'],importOccupancy:async()=>{throw Error('offline')}}),{}));});
