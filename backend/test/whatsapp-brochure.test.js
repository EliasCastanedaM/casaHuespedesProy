import test from "node:test";
import assert from "node:assert/strict";
import {brochureConfig,explicitBrochureRequest,validBrochureInbound,brochureDocumentPayload,claimBrochure} from "../src/modules/meta/whatsapp.brochure.js";
const config=brochureConfig({WHATSAPP_BROCHURE_ENABLED:"true",WHATSAPP_BROCHURE_URL:"https://example.org/revista.pdf"});
test("feature disabled by default; requires public HTTPS URL",()=>{
 assert.equal(brochureConfig({}),null);
 assert.equal(brochureConfig({WHATSAPP_BROCHURE_ENABLED:"true",WHATSAPP_BROCHURE_URL:"http://example.org/revista.pdf"}),null);
 assert.ok(config);
});
test("explicit request and negative cases",()=>{
 for(const text of ["Envíame la revista","¿Tienen un PDF?","folleto","Pásame el catálogo"]) assert.equal(explicitBrochureRequest(text),true,text);
 for(const text of ["Hola","Gracias","No quiero la revista","No me envíes el PDF","¿Cuánto cuesta?"]) assert.equal(explicitBrochureRequest(text),false,text);
});
test("requires fresh signed-message sender identity and WhatsApp text",()=>{
 const now=Date.now(), m={channel:"whatsapp",messageType:"text",externalUserId:"51900000000",phoneNumberId:"123",timestamp:String(Math.floor(now/1000))};
 assert.equal(validBrochureInbound(m,"123",now),true);
 assert.equal(validBrochureInbound({...m,channel:"instagram"},"123",now),false);
 assert.equal(validBrochureInbound({...m,phoneNumberId:"456"},"123",now),false);
 assert.equal(validBrochureInbound({...m,phoneNumberId:""},"123",now),false);
 assert.equal(validBrochureInbound({...m,timestamp:String(Math.floor((now-86400000)/1000))},"123",now),false);
});
test("native document payload",()=>{
 const payload=brochureDocumentPayload({to:"51900000000"},config);
 assert.equal(payload.type,"document"); assert.equal(payload.document.link,config.url);
 assert.match(payload.document.filename,/\.pdf$/);
});
test("durable claim: duplicate suppressed, explicit cooldown different",async()=>{
 const calls=[];const client={query:async(sql,params)=>{calls.push([sql,params]);return {rows:sql.includes("SELECT id FROM")?[{id:1}]:[]}},release(){}};
 const db={connect:async()=>client};const message={externalUserId:"test-user"};
 assert.equal(await claimBrochure({db,message,primaryId:1,config,explicit:false}),null);
 assert.equal(calls.find(([sql])=>sql.includes("SELECT id FROM"))[1][2],1440);
 calls.length=0;
 assert.equal(await claimBrochure({db,message,primaryId:2,config,explicit:true}),null);
 assert.equal(calls.find(([sql])=>sql.includes("SELECT id FROM"))[1][2],1);
});
