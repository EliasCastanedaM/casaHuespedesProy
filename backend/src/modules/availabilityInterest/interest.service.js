import {localized, variants} from "../ai/guest-language.js";
import { loadHumanAssistanceEmail } from "../meta/meta.human-assistance-email.js";
import {pool} from "../../config/db.js";
import {env} from "../../config/env.js";
import {enabled,consent,decline,directInterest,hasOffer,extractFacts,missing,REGISTERED,result,offerForAnswer,INVITE} from "./interest.logic.js";
const channelOK=c=>["whatsapp","instagram","facebook"].includes(c);
const openSQL="status IN ('collecting','new','in_attention')";
const PREPARE="Para preparar su solicitud, indíqueme ";
const SOFT_OFFER="Si desea que administración revise la disponibilidad y la tarifa para su estadía, puede decirme «Quiero consultar disponibilidad».";
const purePriceOrInfo=v=>/\b(?:precio|precios|tarifa|tarifas|cu[aá]nto|costo|consulta|pregunt\w*|informaci[oó]n)\b/i.test(String(v??""));
const SUMMARY="Resumen de su solicitud:";
const greeting=v=>/^(?:hola(?:[,!\s]+(?:buenas(?: tardes| noches)?|buenos d[ií]as))?|buenas(?: tardes| noches)?|buenos d[ií]as|hello|hi)[!?.\s]*$/i.test(String(v??"").trim());
const hasQuestion=v=>/[¿?]|\b(?:consulta|pregunt\w*|quisiera saber|deseo saber|quiero saber|lo q deseo|lo que deseo|informacion|información)\b|^(?:cu[aá]nto|cu[aá]l|qu[eé]|c[oó]mo|d[oó]nde|incluye|tienen|hay)\b|\b(?:cu[aá]nto|precios?|tarifas?|costos?|incluye|total|saldr[ií]a|recomiend\w*|cotiza\w*|presupuesto|ser[ií]an?\s+(?:s\/\s*)?\d+)\b/i.test(String(v??"").trim());
async function recentFacts(message,incomingId,db,includeCurrent=true){
 const rows=(await db.query("SELECT content FROM public.meta_messages WHERE channel=$1 AND external_user_id=$2 AND author='client' AND id<$3 AND id>COALESCE((SELECT max(consent_message_id) FROM public.availability_interests WHERE channel=$1 AND external_user_id=$2 AND notify_status=\'sent\'),0) AND created_at>=now()-interval '24 hours' ORDER BY id DESC LIMIT 40",[message.channel,message.externalUserId,incomingId])).rows.reverse();
 let recent=[];
 for(const row of rows){const t=String(row.content??"").trim();if(greeting(t)||decline(t))recent=[];else recent.push(t);}
 if(includeCurrent)recent.push(message.text);
 return extractFacts(recent);
}
async function previousTurn(message,incomingId,db){
 return (await db.query("SELECT id,author,content,status,created_at FROM public.meta_messages WHERE channel=$1 AND external_user_id=$2 AND id<$3 AND author<>'system' AND message_type='text' ORDER BY id DESC LIMIT 1",[message.channel,message.externalUserId,incomingId])).rows[0];
}
const delivered=prior=>prior?.author==="assistant"&&["sent","delivered","read"].includes(prior.status)&&Date.now()-Date.parse(prior.created_at)<=86400000;
// A question about services must not erase an ongoing availability preparation.
// Search only this exchange, stopping at a fresh greeting, decline or admin reply.
export async function activePreparation(message,incomingId,db=pool,{includeSoft=false}={}){
 const rows=(await db.query(`SELECT id,author,content,status,created_at FROM public.meta_messages
   WHERE channel=$1 AND external_user_id=$2 AND id<$3 AND message_type='text'
     AND author<>'system' AND created_at>=now()-interval '24 hours'
     AND id>COALESCE((SELECT max(consent_message_id) FROM public.availability_interests
       WHERE channel=$1 AND external_user_id=$2 AND notify_status='sent'),0)
   ORDER BY id DESC LIMIT 40`,[message.channel,message.externalUserId,incomingId])).rows;
 for(const row of rows){
  if(row.author==="admin"||(row.author==="client"&&(greeting(row.content)||decline(row.content))))return false;
  if(delivered(row)&&([PREPARE,...variants("ask")].some(v=>row.content?.includes(v))||hasOffer(row.content)||(includeSoft&&[SOFT_OFFER,...variants("soft")].some(v=>row.content?.includes(v)))))return true;
 }
 return false;
}
function preparedReply(facts,reply="",lang="es"){
 const base=String(reply??"").split(INVITE).join("").trim();
 const needs=missing(facts);
 const labels=localized(lang,"labels");
 if(labels){
  const fields=localized(lang,"fields");
  const room=facts.room_name?.startsWith("Sin preferencia")?
    ({en:"No preference",pt:"Sem preferência",fr:"Sans préférence"})[lang]:facts.room_name;
  const values=[room,facts.dates_text,facts.guests_text,facts.preferences_text];
  const summary=needs.length
    ? localized(lang,"ask")+needs.map(v=>fields[v.includes("habitación")?0:v.includes("fechas")?1:v.includes("adultos")?2:3]).join(", ")+"."
    : [labels[0],...values.map((v,i)=>v?"• "+labels[i+1]+": "+v:"").filter(Boolean),"",localized(lang,"invite")].join("\n");
  return [base,summary].filter(Boolean).join("\n\n");
 }
 const summary=needs.length
   ? PREPARE+needs.join(", ")+". "+(!facts.room_name?"Si aún no ha elegido habitación, puede indicar «sin preferencia».":"")
   : SUMMARY+"\n• Habitación: "+facts.room_name+"\n• Fechas: "+facts.dates_text+"\n• Huéspedes: "+facts.guests_text+(facts.preferences_text?"\n• Preferencias: "+facts.preferences_text:"")+"\n\n"+INVITE;
 return [base,summary.trim()].filter(Boolean).join("\n\n");
}
export async function prepareInterestOffer(message,incomingId,reply="",db=pool){
 if(!enabled()||!incomingId||!channelOK(message.channel))return reply;
 const open=(await db.query("SELECT 1 FROM public.availability_interests WHERE channel=$1 AND external_user_id=$2 AND status IN ('new','in_attention') LIMIT 1",[message.channel,message.externalUserId])).rows.length;
 if(open)return String(reply??"").split(INVITE).join("").trim()||localized(message.lang,"registered",REGISTERED);
 return preparedReply(await recentFacts(message,incomingId,db),reply,message.lang);
}
export async function interestTurn(message,incomingId,db=pool){
 if(!enabled()||!incomingId||!channelOK(message.channel)||message.messageType!=="text")return null;
 const registered=localized(message.lang,"registered",REGISTERED);
 const sent=localized(message.lang,"sent","Su solicitud ya fue enviada a nuestra administración. 😊");
 const key=[message.channel,message.externalUserId];
 const current=(await db.query("SELECT * FROM public.availability_interests WHERE channel=$1 AND external_user_id=$2 AND "+openSQL+" ORDER BY id DESC LIMIT 1",key)).rows[0];
 if(current){
  if(Number(incomingId)<Number(current.consent_message_id))return {skip:true};
  if(Number(incomingId)===Number(current.consent_message_id))return result(current.notify_status==="sent"?sent:current.status==="collecting"?preparedReply(current,"",message.lang):registered);
  if(current.status==="collecting"){
   if(decline(message.text)){
    await db.query("UPDATE public.availability_interests SET status='closed',notify_status='cancelled',updated_at=now() WHERE id=$1 AND status='collecting'",[current.id]);
    return result(localized(message.lang,"declined","De acuerdo. 😊 Si tiene otra consulta sobre el hospedaje, puedo ayudarle."));
   }
   const facts=extractFacts([message.text]);
   if(Object.keys(facts).length&&!hasQuestion(message.text)){
    const combined={...current,...facts};
    // A legacy incomplete consent is not a definitive confirmation of the completed summary.
    await db.query("UPDATE public.availability_interests SET status='closed',notify_status='cancelled',updated_at=now() WHERE id=$1 AND status='collecting'",[current.id]);
    return result(preparedReply(combined,"",message.lang));
   }
   if(consent(message.text))return result(preparedReply(current,"",message.lang));
   return null;
  }
  if(consent(message.text))return result(current.notify_status==="sent"?sent:registered);
  return null;
 }
 if(consent(message.text)){
  const prior=await previousTurn(message,incomingId,db);
  const facts=await recentFacts(message,incomingId,db,false);
  if(!delivered(prior)||!hasOffer(prior.content)||missing(facts).length||!["es","en","fr","pt"].some(lang=>prior.content.includes(preparedReply(facts,"",lang))))
    return result(preparedReply(facts,localized(message.lang,"labels")?"":"Con gusto. 😊",message.lang));
  const inserted=await db.query("INSERT INTO public.availability_interests(channel,external_user_id,offer_message_id,consent_message_id,customer_name,room_name,reference_rate,dates_text,guests_text,preferences_text,status) VALUES($1,$2,$3,$4,(SELECT customer_name FROM public.meta_conversations WHERE channel=$1 AND external_user_id=$2 LIMIT 1),$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id",[...key,prior.id,incomingId,facts.room_name??null,null,facts.dates_text??null,facts.guests_text??null,facts.preferences_text??null,"new"]);
  return result(registered);
 }
 if(decline(message.text)){
  if(await activePreparation(message,incomingId,db))return result(localized(message.lang,"declined","De acuerdo. 😊 Puede seguir consultándome sobre el hospedaje cuando lo desee."));
  return null;
 }
 if(directInterest(message.text)&&!hasQuestion(message.text))return result(await prepareInterestOffer(message,incomingId,localized(message.lang,"labels")?"":"Con gusto, puedo orientarle sobre su estadía. 😊",db));
 if(!hasQuestion(message.text)&&(Object.keys(extractFacts([message.text])).length || /\d+\s*(?:años|anos|ans|years old)/i.test(message.text))){
  if(await activePreparation(message,incomingId,db)){
   const previous=await recentFacts(message,incomingId,db,false), current=await recentFacts(message,incomingId,db,true);
   if(JSON.stringify(previous)!==JSON.stringify(current))return result(await prepareInterestOffer(message,incomingId,"",db));
  }
 }
 return null;
}
export async function addInterestInvitation(message,incomingId,reply,db=pool){
 if(!enabled()||!incomingId||!reply||!channelOK(message.channel))return reply;
 const key=[message.channel,message.externalUserId];
 const exists=(await db.query("SELECT 1 FROM public.availability_interests WHERE channel=$1 AND external_user_id=$2 AND "+openSQL+" LIMIT 1",key)).rows.length;
 if(exists)return reply;
 const offered=offerForAnswer(message.text,reply);
 if(decline(message.text)||greeting(message.text))return reply;
 if(directInterest(message.text)&&!purePriceOrInfo(message.text))return prepareInterestOffer(message,incomingId,reply,db);
 if(hasOffer(offered)&&!await activePreparation(message,incomingId,db,{includeSoft:true}))return reply+"\n\n"+localized(message.lang,"soft",SOFT_OFFER);
 return reply;
}
const escape=v=>String(v??"Pendiente").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// The link only opens a draft in the guest's WhatsApp; no message is sent automatically.
export function buildWhatsAppDraft(row){
 const phone=String(row.external_user_id??"").trim();
 if(row.channel!=="whatsapp"||!/^\+?[1-9]\d{8,14}$/.test(phone))return null;
 const value=v=>String(v??"").replace(/\s+/g," ").trim().slice(0,350);
 const first=value(row.customer_name).split(" ")[0];
 const room=value(row.room_name);
 const lines=[first?"Hola, "+first+". 😊":"Hola. 😊","Le saluda Pepe, de Casa Huéspedes Pimentel.","","Recibimos su solicitud de hospedaje."];
 if(row.dates_text)lines.push("• Fechas: "+value(row.dates_text));
 if(row.guests_text)lines.push("• Huéspedes: "+value(row.guests_text));
 if(room&&!room.startsWith("Sin preferencia"))lines.push("• Habitación de interés: "+room);
 if(row.preferences_text)lines.push("• Preferencias: "+value(row.preferences_text));
 lines.push("",room&&!room.startsWith("Sin preferencia")?"Con gusto le ayudaré a verificar la disponibilidad y la tarifa correspondiente para su estadía.":"Con gusto le ayudaré a elegir una habitación y verificar la disponibilidad y tarifa para su estadía.","¡Gracias por contactarnos! 🌊");
 const text=lines.join("\n");
 return {text,url:"https://wa.me/"+phone.replace(/^\+/,"")+"?text="+encodeURIComponent(text)};
}
export function buildInterestEmail(row){
 const url="https://www.casahuespedespimentel.com/admin/mensajes?channel="+encodeURIComponent(row.channel)+"&contact="+encodeURIComponent(row.external_user_id);
 const draft=buildWhatsAppDraft(row);
 const phone=String(row.external_user_id??"").trim().replace(/^\+/,"");
 const contact=draft?"+"+phone:"Responder desde el panel";
 const fields=[["Cliente",row.customer_name||"Sin nombre confirmado"],["Canal",row.channel],["Contacto",contact],["Habitación",row.room_name],["Tarifa base referencial por noche (no tarifa final)",row.reference_rate?"S/ "+row.reference_rate:"Pendiente"],["Fechas indicadas por el huésped",row.dates_text],["Huéspedes",row.guests_text],["Preferencias",row.preferences_text]];
 const html="<div style='font-family:Arial;color:#2b2118;max-width:640px;margin:auto'><h1 style='color:#003647'>Nueva solicitud de disponibilidad #"+escape(row.id)+"</h1><p>Señor Pepe, un huésped confirmó expresamente su interés. No se ha creado ni bloqueado una reserva.</p><table style='width:100%;border-collapse:collapse'>"+fields.map(([k,v])=>"<tr><th style='text-align:left;padding:10px;border-bottom:1px solid #ddd'>"+escape(k)+"</th><td style='padding:10px;border-bottom:1px solid #ddd'>"+escape(v||"Pendiente")+"</td></tr>").join("")+"</table><p>Verifique las fechas, capacidad, disponibilidad y tarifa final con el huésped.</p>"+(draft?"<div style='background:#f3f8f4;border:1px solid #d5e5d8;padding:16px;border-radius:8px'><p style='font-weight:bold'>Mensaje sugerido para el huésped</p><p>"+escape(draft.text).replace(/\n/g,"<br>")+"</p><p><a href='"+escape(draft.url)+"' style='display:inline-block;background:#167944;color:white;padding:14px 20px;text-decoration:none;border-radius:6px;font-weight:bold'>Responder por WhatsApp</a></p><p style='font-size:12px;color:#52605a'>Se abrirá el chat con el mensaje listo para revisar y enviar manualmente.</p></div>":"<p><a href='"+escape(url)+"' style='display:inline-block;background:#003647;color:white;padding:12px 20px;text-decoration:none;border-radius:6px;font-weight:bold'>Abrir conversación en el panel administrativo</a></p>")+"</div>";
 return {subject:"Casa Huéspedes Pimentel | Solicitud de disponibilidad #"+row.id,html};
}
export async function sendInterestEmail(row, options){
 return sendHotelEmail(buildInterestEmail(row), options);
}
async function sendHotelEmail(email,{fetchImpl=fetch,to=process.env.CHP_AVAILABILITY_EMAIL||env.hotelNotificationEmail}={}){
 if(!env.brevo.apiKey||!env.brevo.senderEmail||!to)throw Object.assign(new Error("Configuración de correo incompleta"),{definitive:true});

 const response=await fetchImpl("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{accept:"application/json","api-key":env.brevo.apiKey,"content-type":"application/json"},body:JSON.stringify({sender:{email:env.brevo.senderEmail,name:env.brevo.senderName},to:[{email:to}],subject:email.subject,htmlContent:email.html}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Object.assign(new Error("Proveedor HTTP "+response.status),{retryable:response.status===429,definitive:response.status>=400&&response.status<500});
 const body=await response.json();
 if(!body?.messageId)throw new Error("Aceptación sin identificador");
 return body.messageId;
}
export async function processInterestEmails(db=pool,send=sendInterestEmail){
 if(!enabled())return;
 await db.query("UPDATE public.availability_interests SET status='closed',notify_status='cancelled',updated_at=now() WHERE status='collecting' AND collect_until<=now()");
 if(process.env.CHP_AVAILABILITY_EMAIL_ENABLED!=="true")return;
 return drainEmailQueue(db,send,false);
}

export async function processHumanAssistanceEmails(db=pool){
 if(process.env.CHP_AVAILABILITY_EMAIL_ENABLED==="false")return;
 return drainEmailQueue(db,async row=>{
   let email;
   try { email=await loadHumanAssistanceEmail(row.id,db); }
   catch { throw Object.assign(new Error("Historial no disponible"),{retryable:true,definitive:true,history:true}); }
   if(!email)return null;
   return sendHotelEmail(email);
 },true);
}

async function drainEmailQueue(db,send,human){
 const table=human?"public.human_assistance_emails":"public.availability_interests";
 // A lost response may already have been accepted by Brevo; do not resend
 // automatically when delivery is uncertain. Staff can review this in the panel.
 await db.query(`UPDATE ${table} SET notify_status='uncertain',last_error='Envío interrumpido; verificar proveedor',updated_at=now() WHERE notify_status='sending' AND locked_at<now()-interval '5 minutes'`);
 for(let i=0;i<10;i++){
  const row=(await db.query(`UPDATE ${table} SET notify_status='sending',attempts=attempts+1,locked_at=now(),updated_at=now() WHERE id=(SELECT id FROM ${table} WHERE ${human ? "" : "status IN ('new','in_attention') AND "}notify_status='pending' AND next_attempt_at<=now() AND attempts<5 ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`)).rows[0];
  if(!row)break;
  try{
   const id=await send(row);
   if(human && id===null){
     // This outbox has no cancelled state. Record a terminal suppression,
     // never an acceptance or an automatic retry.
     await db.query(`UPDATE public.human_assistance_emails
       SET notify_status='failed',last_error='Aviso suprimido por cambio de contexto antes del envío',
           locked_at=NULL,updated_at=now()
       WHERE id=$1 AND notify_status='sending'`,[row.id]);
     continue;
   }
   if (human) {
     await db.query(`UPDATE public.human_assistance_emails
       SET notify_status='sent',notified_at=now(),provider_message_id=$2,
           locked_at=NULL,last_error=NULL,updated_at=now()
       WHERE id=$1 AND notify_status='sending'`,[row.id,id]);
     continue;
   }
   // Only a successful provider acceptance of a definitive consent may pause AI.
   await db.query(`WITH sent AS (
     UPDATE public.availability_interests SET notify_status='sent',notified_at=now(),provider_message_id=$2,locked_at=NULL,last_error=NULL,updated_at=now()
     WHERE id=$1 AND notify_status='sending' RETURNING channel,external_user_id,offer_message_id,consent_message_id,status
   ) UPDATE public.meta_conversations c SET handoff_active=true,handoff_requested_at=now(),handoff_resolved_at=NULL,updated_at=now()
   FROM sent s JOIN public.meta_messages o ON o.id=s.offer_message_id
   JOIN public.meta_messages m ON m.id=s.consent_message_id
   WHERE c.channel=s.channel AND c.external_user_id=s.external_user_id
     AND s.status IN ('new','in_attention') AND NOT c.handoff_active AND c.resolved_at IS NULL
     AND o.author='assistant' AND o.channel=s.channel AND o.external_user_id=s.external_user_id
     AND (position($3 in o.content)>0 OR EXISTS (SELECT 1 FROM unnest($4::text[]) AS v(invite) WHERE position(v.invite in o.content)>0)) AND m.author='client' AND m.channel=s.channel AND m.external_user_id=s.external_user_id
     AND (c.handoff_resolved_at IS NULL OR c.handoff_resolved_at<=m.created_at)`,[row.id,id,INVITE,variants("invite")]);
  }catch(e){
   const status=e.retryable&&row.attempts<5?"pending":e.definitive?"failed":"uncertain";
   await db.query(`UPDATE ${table} SET notify_status=$2,last_error=$3,next_attempt_at=now()+($4::int*interval '1 minute'),locked_at=NULL,updated_at=now() WHERE id=$1 AND notify_status='sending'`,[row.id,status,e.history?"Historial no disponible":e.retryable?"Límite temporal del proveedor":e.definitive?"Proveedor rechazó el correo":"Confirmación de envío incierta",Math.min(30,2**row.attempts)]);
  }
 }
}
export async function listInterests({id,status,limit=100,offset=0}={},db=pool){
 const params=[id||null,status||null,Math.min(100,Math.max(1,Number(limit)||100)),Math.max(0,Math.min(100000,Number(offset)||0))];
 return (await db.query("SELECT id,channel,external_user_id,customer_name,room_name,reference_rate,dates_text,guests_text,preferences_text,status,notify_status,attempts,last_error,notified_at,created_at,updated_at FROM public.availability_interests WHERE ($1::bigint IS NULL OR id=$1) AND ($2::text IS NULL OR status=$2) ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4",params)).rows;
}
export async function setInterestStatus(id,status,db=pool){
 if(!["new","in_attention","converted","closed"].includes(status))throw Object.assign(new Error("Estado inválido"),{statusCode:400});
 const row=(await db.query("UPDATE public.availability_interests SET status=$2,notify_status=CASE WHEN $2 IN ('converted','closed') AND notify_status='pending' THEN 'cancelled' ELSE notify_status END,updated_at=now() WHERE id=$1 RETURNING id,status,notify_status",[id,status])).rows[0];
 if(!row)throw Object.assign(new Error("Solicitud no encontrada"),{statusCode:404});
 return row;
}
