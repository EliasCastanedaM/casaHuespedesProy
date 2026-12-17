
import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeExternalOccupancy,compareSnapshots} from '../src/modules/integrations/occupancy.contract.js';
const e={provider:'ical',account:'hotel',listing:'305',uid:'1',start:'2027-01-01',end:'2027-01-03',status:'occupied'};
test('external identity includes account and listing; no invented guest or price',()=>{const a=normalizeExternalOccupancy(e);assert.notEqual(a.identity,normalizeExternalOccupancy({...e,listing:'205'}).identity);assert.equal(a.guest,undefined);});
test('missing events never release occupancy automatically',()=>{assert.equal(compareSnapshots([e],[]).missing.length,0);const a=compareSnapshots([e],[],{complete:true});assert.equal(a.missing.length,1);assert.equal(a.releaseAutomatically,false);});
test('reject invalid dates and duplicate identifiers',()=>{assert.throws(()=>normalizeExternalOccupancy({...e,start:'2027-02-30'}));assert.throws(()=>compareSnapshots([],[e,e]));});
