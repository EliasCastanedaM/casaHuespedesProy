// Offline regression matrix: real routing and pricing functions, simulated model facts.
// No HTTP, customer records, email or inventory access.
import test from "node:test";
import assert from "node:assert/strict";
import {planParty,describeParty} from "../src/modules/ai/ai.party.js";
import {stayEstimate,amountFollowUp} from "../src/modules/ai/ai.stay-estimate.js";
import {isOpeningGreetingOnly} from "../src/modules/ai/ai.pricing.js";
import {guestLanguage} from "../src/modules/ai/guest-language.js";
import {isHumanAssistanceRequest} from "../src/modules/ai/ai.human-assistance.js";
import {policyQuestionFocus} from "../src/modules/ai/ai.policy-focus.js";
import {classifyServiceInquiry} from "../src/modules/ai/ai.services-info.js";
import {formatTourismReply} from "../src/modules/ai/ai.tourism.js";
import {paymentInformationType} from "../src/modules/ai/ai.payment-info.js";
import {explicitBrochureRequest} from "../src/modules/meta/whatsapp.brochure.js";
import {individualGrant} from "../src/modules/meta/individual-ai.js";
import {consent} from "../src/modules/availabilityInterest/interest.logic.js";
const catalog=[
  {
    "slug": "matrimonial",
    "capacity": 2,
    "bed_description": "1 cama de 2 plazas",
    "occupancy_rates": {
      "1": 100,
      "2": 120
    }
  },
  {
    "slug": "doble",
    "capacity": 2,
    "bed_description": "2 camas de 1½ plazas",
    "occupancy_rates": {
      "1": 120,
      "2": 140
    }
  },
  {
    "slug": "matrimonial-ejecutiva",
    "capacity": 2,
    "bed_description": "1 cama de 2 plazas",
    "occupancy_rates": {
      "1": 120,
      "2": 140
    }
  },
  {
    "slug": "triple",
    "capacity": 3,
    "bed_description": "3 camas de 1½ plazas",
    "occupancy_rates": {
      "1": 170,
      "2": 190,
      "3": 210
    }
  },
  {
    "slug": "familiar",
    "capacity": 5,
    "bed_description": "2 camas de 2 plazas + 3 camas de 1½ plazas",
    "occupancy_rates": {
      "1": 170,
      "2": 190,
      "3": 210,
      "4": 230,
      "5": 250
    }
  },
  {
    "slug": "familiar-2",
    "capacity": 5,
    "bed_description": "1 cama de 2 plazas + 2 camas de 1½ plazas + 1 cama de 1 plaza",
    "occupancy_rates": {
      "1": 170,
      "2": 190,
      "3": 210,
      "4": 230,
      "5": 250
    }
  }
];
const verified=config=>({review_status:"verified",config});
const rules={
 ninos_0_4:verified({max_age:4,no_charge_when_using_existing_beds:true}),
 ninos_5_8:verified({min_age:5,max_age:8,amount_pen:20,charge_frequency:"child_per_night"}),
 ninos_9_mas:verified({min_age:9,adult_rate_confirmed:true}),
 mascotas:verified({amount_pen:20,charge_frequency:"pet_per_night"})
};
const plan=(s,config=rules)=>planParty({adults:2,ages:[],nights:2,...s},catalog,config);
const triple={adults:3,requested:["triple"]};
const quote=stayEstimate({arrival:"2026-12-26",departure:"2026-12-28",options:[{slug:"triple",rooms:1}]});
const ask=(question,content=quote)=>amountFollowUp(question,[{author:"assistant",content}]);
let n=0;
function cases(topic,list,fn){
 for(const [i,q] of list.entries()){
   n++;
   test(topic+" "+(i+1)+" "+JSON.stringify(q),()=>fn(q,i));
 }
}
const seq=m=>Array.from({length:m},(_,i)=>i+1);
cases("saludos",["Hola","Holi","Buenas","Hola!!!","Buenos días","Hola buenas tardes","Hello","Bonjour","Boa noite","Hola, ¿precios?"],(q,i)=>assert.equal(isOpeningGreetingOnly(q),i<9));
const pdf=[[2,[]],[2,[0]],[2,[7]],[2,[7,0]],[3,[]],[2,[5,9]],[4,[]],[3,[4,10]],[4,[7,11]],[6,[7,11]]];
cases("grupo",pdf.concat(pdf.map(([a,k])=>[a,k,true]),[[1,[]],[5,[]],[2,[1,2]],[2,[8,9]],[1,[17]]]),([adults,ages,separateBeds=false])=>{
 const result=plan({adults,ages,separateBeds});
 assert.ok(result.plans?.length);
 for(const p of result.plans){
   assert.equal(p.rooms.reduce((a,r)=>a+r.adults,0),adults);
   assert.deepEqual(p.rooms.flatMap(r=>r.ages).sort(),[...ages].sort());
   assert.ok(p.rooms.every(r=>r.adults>=1&&(!separateBeds||r.beds>=r.count)));
   if(adults+ages.length>5)assert.ok(p.rooms.length>=2);
 }
});
const prices=[["matrimonial",2,120,160],["matrimonial-ejecutiva",2,140,180],["doble",2,140,200],["triple",3,210,240],["familiar",5,250,280],["familiar-2",5,250,280]];
const dates=[["2026-12-24","2026-12-25",1,0],["2026-12-25","2026-12-27",1,1],["2026-12-26","2026-12-28",0,2],["2027-03-15","2027-03-17",1,1],["2027-03-16","2027-03-19",3,0]];
cases("temporadas",prices.flatMap(p=>dates.map(d=>[...p,...d])),([slug,adults,base,high,arrival,departure,b,h])=>{
 const first=plan({adults,requested:[slug],arrival,departure}).plans[0];
 assert.equal(first.rooms[0].slug,slug);
 assert.equal(first.cents,(base*b+high*h)*100);
});
cases("costos",seq(7).flatMap(n=>seq(5).map(a=>[n,a])),([nights,adults])=>{
 const expected=[0,100,120,210,230,250][adults]*nights;
 const result=plan({adults,nights});
 assert.equal(result.plans[0].cents,expected*100);
 assert.ok(describeParty(result).includes("S/ "+expected));
});
cases("edades y mascotas",[...seq(18).map(n=>n-1),null,"mascota"],age=>{
 const r=age==="mascota"?plan({pets:2}):plan({ages:[age],shareYoung:true,parentsShare:true});
 if(age===null)return assert.equal(r.ask,"ages");
 if(age>=5&&age<=8){
   const independent=plan({ages:[age],separateBeds:true});
   assert.equal(independent.plans[0].cents,42000);
   assert.equal(independent.plans[0].rooms[0].slug,"triple");
 }
 assert.equal(r.plans[0].cents,(age==="mascota"?160:age<=4?120:age<=8?160:210)*200);
});
cases("servicios",["wifi","cochera","desayuno","baño","taxi","televisión","ventilador","cocina","terraza","solarium","lavandería","limpieza","parrilla","agua caliente","internet"],q=>assert.ok(classifyServiceInquiry("¿Tienen "+q+"?").slugs.length));
cases("políticas",seq(15),age=>assert.deepEqual(policyQuestionFocus("¿Cuánto paga un niño de "+age+" años?").ages,[age]));
cases("turismo",["¿Qué hacer en Pimentel?","¿Qué lugares turísticos hay?","¿Qué museos puedo visitar?","¿Restaurantes en Pimentel?","¿Qué playas hay?","¿Dónde queda el muelle de Pimentel?","¿Qué visitar en Lambayeque?","¿Qué atractivos turísticos hay en Chiclayo?","¿Dónde comer en Pimentel?","¿Qué museos hay en Lambayeque?"],q=>assert.ok(formatTourismReply(q)));
cases("pago",["Yape","Plin","Visa","efectivo","tarjetas","BCP","CCI","transferencia","cuenta bancaria","Mastercard"],q=>assert.equal(paymentInformationType("¿Aceptan "+q+"?"),"payment_information"));
cases("contexto",seq(30),n=>{
 const yes=ask("O sea serían 480 soles");
 const corrected=ask("¿Y si fueran "+n+" noches?",yes);
 assert.ok(corrected.includes("S/ "+240*n));
 assert.doesNotMatch(ask("¿9999?",corrected),/^Sí/);
});
cases("atención humana",["Pásame con un asesor","Quiero hablar con alguien","Necesito un humano","Quiero hablar con Pepe","Atención personal","Prefiero una persona","Quiero un asesor","Quiero hablar con recepción","Necesito un agente","Atención humana","no quiero hablar con un asesor","no necesito un humano","sin atención humana","no me derives","solo precios"],(q,i)=>assert.equal(isHumanAssistanceRequest(q),i<10));
cases("consentimiento",["Sí quiero","sí, quiero","SIM QUERO","oui je veux","yes I do","sí","ok","quizá","no","precio","quiero información","reserva","más tarde","cuánto sale","si quiero ver fotos"],(q,i)=>assert.equal(consent(q),i<5));
cases("idiomas",["hola","bonjour","hi","ola","buenas","hello","merci","obrigado","dos noches","what","precios","quartos","nuits","rooms","gracias"],(q,i)=>assert.equal(guestLanguage("480",[{author:"client",content:q}]),"es fr en pt es en fr pt es en es pt fr en es".split(" ")[i]));
cases("revista",["revista","envíame el PDF","quiero el catálogo","brochure","más información","no me mandes la revista","hola","precio","quiero dos habitaciones","tengo más información del viaje"],(q,i)=>assert.equal(explicitBrochureRequest(q),i<5));
cases("escritura informal",["osea seria","o sea","entonces","total","en total","seria","serian","sale","son","S/","¿sería","osea son","o sea serían","entonces seria","sería en total"],q=>assert.match(ask(q+" 480?"),/^Sí/));
cases("límites",["reserva","pagué","confirmar","disponibilidad","contactar","separar","descuento","autorizar","anular","cancelar","bloquear","tarjeta","pago","cobrar","garantizar"],q=>assert.equal(ask(q+" 480"),null));
cases("canales",["whatsapp","facebook","instagram","web","tiktok"].flatMap(channel=>[null,false,true].map(active=>[channel,active])),async ([channel,active])=>{
 const db={query:async(sql,args)=>{
   assert.match(sql,/handoff_active IS FALSE/);
   assert.match(sql,/handoff_resolved_at > s.updated_at/);
   assert.match(sql,/m.created_at >= c.handoff_resolved_at/);
   assert.deepEqual(args,[channel,"test",1]);
   return {rows:active?[{grant_id:"one"}]:[]};
 }};
 assert.equal(await individualGrant(db,channel,"test",1),active&&["whatsapp","facebook","instagram"].includes(channel)?"one":null);
});
assert.equal(n,300);
