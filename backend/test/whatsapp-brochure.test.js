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
test("conversation-start and explicit-request rules with durable deduplication",async()=>{
 const config = brochureConfig({WHATSAPP_BROCHURE_ENABLED:"true",WHATSAPP_BROCHURE_URL:"https://example.org/revista.pdf"});
 const message={externalUserId:"test-user",messageId:"wamid.test"};
 for(const [state,explicit,expected] of [
   [{continuing_conversation:false,already_claimed:false},false,true],
   [{continuing_conversation:true,already_claimed:false},false,false],
   [{continuing_conversation:true,already_claimed:false},true,true],
   [{continuing_conversation:false,already_claimed:true},true,false],
   [null,true,false]
 ]) {
   const calls=[];
   const client={query:async(sql,params)=>{calls.push([sql,params]);return {rows:sql.includes("SELECT primary_reply")?(state?[state]:[]):sql.includes("INSERT INTO meta_messages")?[{id:42}]:[]}},release(){}};
   const result=await claimBrochure({db:{connect:async()=>client},message,primaryId:1,config,explicit});
   assert.equal(Boolean(result),expected);
   assert.equal(calls.some(([sql])=>sql.includes("INSERT INTO meta_messages")),expected);
   assert.deepEqual(calls.find(([sql])=>sql.includes("SELECT primary_reply"))[1],["test-user",1,"wamid.test"]);
   assert.ok(calls.find(([sql])=>sql.includes("INTERVAL '24 hours'")));
 }
});
