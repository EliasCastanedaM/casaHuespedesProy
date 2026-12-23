import test from "node:test";
import assert from "node:assert/strict";
import {brochureConfig,explicitBrochureRequest,validBrochureInbound,brochureDocumentPayload,claimBrochure,isNewBrochureConversation,validSocialBrochureInbound,socialBrochurePayload} from "../src/modules/meta/whatsapp.brochure.js";
const config=brochureConfig({WHATSAPP_BROCHURE_ENABLED:"true",WHATSAPP_BROCHURE_URL:"https://example.org/revista.pdf"});
test("feature disabled by default; requires public HTTPS URL",()=>{
 assert.equal(brochureConfig({}),null);
 assert.equal(brochureConfig({WHATSAPP_BROCHURE_ENABLED:"true",WHATSAPP_BROCHURE_URL:"http://example.org/revista.pdf"}),null);
 assert.ok(config);
});
test("explicit request and negative cases",()=>{
 for(const text of ["Envíame la revista","¿Tienen un PDF?","folleto","Pásame el catálogo","Quiero más información","¿Me brindas más info?","Más detalles por favor","Información adicional","Can I get more information?"]) assert.equal(explicitBrochureRequest(text),true,text);
 for(const text of ["Hola","Gracias","No quiero la revista","No me envíes el PDF","¿Cuánto cuesta?","Buenos días","Hola, ¿hay habitaciones?","No quiero más información","No me envíes más detalles","No necesito información adicional","No tengo más información","Gracias por la información adicional","Ya recibí más información"]) assert.equal(explicitBrochureRequest(text),false,text);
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
test("explicit-request rules with durable deduplication",async()=>{
 const config = brochureConfig({WHATSAPP_BROCHURE_ENABLED:"true",WHATSAPP_BROCHURE_URL:"https://example.org/revista.pdf"});
 const message={externalUserId:"test-user",messageId:"wamid.test"};
 for(const [state,explicit,expected] of [
   [{continuing_conversation:false,already_claimed:false},false,false],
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
   if (explicit) {
     assert.deepEqual(calls.find(([sql])=>sql.includes("SELECT primary_reply"))[1],["test-user",1,"wamid.test","whatsapp"]);
     assert.ok(calls.find(([sql])=>sql.includes("INTERVAL '24 hours'")));
   } else assert.equal(calls.length,0);
 }
});

test("greetings never send a brochure without an explicit request",async()=>{
 for(const [greeting,continuing,claimed,expected] of [
   [true,true,false,false],[true,false,false,false],[true,true,true,false],
   [false,true,false,false],[false,false,false,false]
 ]) {
   const client={query:async(sql,params)=>{
     if(sql.includes("SELECT primary_reply")) {
       assert.deepEqual(params,["u",1,"m","whatsapp"]);
       assert.match(sql,/INTERVAL '24 hours'/);
       return {rows:[{continuing_conversation:continuing,already_claimed:claimed}]};
     }
     return {rows:sql.includes("INSERT INTO")?[{id:42}]:[]};
   },release(){}};
   const result=await claimBrochure({db:{connect:async()=>client},message:{externalUserId:"u",messageId:"m"},primaryId:1,config,explicit:false,greeting});
   assert.equal(Boolean(result),expected);
 }
});
test("welcome session lookup requires matching inbound and no recent messages",async()=>{
 const message={externalUserId:"u",messageId:"m"};
 for(const state of [true,false]) {
   const db={query:async(sql,params)=>{assert.match(sql,/INTERVAL '24 hours'/);assert.deepEqual(params,["u",1,"m","whatsapp"]);return {rows:[{new_conversation:state}]};}};
   assert.equal(await isNewBrochureConversation(db,message,1),state);
 }
 assert.equal(await isNewBrochureConversation(null,message,1),false);
});

test("social files use native attachments and account-bound fresh millisecond timestamps",()=>{
 const now=Date.now();
 for(const channel of ["instagram","facebook"]) {
   const msg={channel,messageType:"text",externalUserId:"guest",businessAccountId:"business",timestamp:String(now)};
   assert.equal(validSocialBrochureInbound(msg,"business",now),true);
   assert.equal(validSocialBrochureInbound(msg,"wrong",now),false);
   assert.equal(validSocialBrochureInbound({...msg,businessAccountId:""},"business",now),false);
   assert.equal(validSocialBrochureInbound({...msg,timestamp:String(now-86400000)},"business",now),false);
   assert.equal(validSocialBrochureInbound({...msg,messageType:"image"},"business",now),false);
   const payload=socialBrochurePayload(channel,"guest",config);
   assert.deepEqual(payload.message,{attachment:{type:"file",payload:{url:config.url}}});
   assert.deepEqual(payload.recipient,{id:"guest"});
   assert.equal(payload.messaging_type,channel==="facebook"?"RESPONSE":undefined);
   const vars={WHATSAPP_BROCHURE_ENABLED:"true",WHATSAPP_BROCHURE_URL:config.url};
   assert.ok(brochureConfig(vars,channel));
   assert.equal(brochureConfig({...vars,[channel.toUpperCase()+"_BROCHURE_ENABLED"]:"false"},channel),null);
 }
});
test("claims and session lookups remain isolated by channel",async()=>{
 for(const channel of ["instagram","facebook"]) {
   const message={channel,externalUserId:"same-id",messageId:"mid"};
   const client={query:async(sql,params)=>{
     if(sql.includes("SELECT primary_reply")){
       assert.deepEqual(params,["same-id",1,"mid",channel]);
       assert.ok(sql.includes("previous.channel=$4") && sql.includes("document.channel=$4"));
       return {rows:[{continuing_conversation:true,already_claimed:false}]};
     }
     if(sql.includes("INSERT INTO")) {assert.equal(params[3],channel);return {rows:[{id:42}]};}
     return {rows:[]};
   },release(){}};
   assert.ok(await claimBrochure({db:{connect:async()=>client},message,primaryId:1,config,explicit:true,greeting:false}));
   const db={query:async(sql,params)=>{assert.equal(params[3],channel);return {rows:[{new_conversation:true}]};}};
   assert.equal(await isNewBrochureConversation(db,message,1),true);
 }
});
