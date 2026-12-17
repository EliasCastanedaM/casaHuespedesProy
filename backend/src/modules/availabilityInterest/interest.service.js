import {pool} from "../../config/db.js";
import {env} from "../../config/env.js";
import {enabled,consent,decline,directInterest,hasOffer,roomMatches,invitation,extractFacts,missing,ASK_PREFIX,REGISTERED,result,offerForAnswer,INVITE} from "./interest.logic.js";
const channelOK=c=>["whatsapp","instagram","facebook"].includes(c);
const openSQL="status IN ('collecting','new','in_attention')";
export async function interestTurn(message,incomingId,db=pool){
 if(!enabled()||!incomingId||!channelOK(message.channel)||message.messageType!=="text")return null;
 const key=[message.channel,message.externalUserId];
 const current=(await db.query("SELECT * FROM public.availability_interests WHERE channel=$1 AND external_user_id=$2 AND "+openSQL+" ORDER BY id DESC LIMIT 1",key)).rows[0];
 if(current){
  if(current.status==="collecting"){
   if(decline(message.text)){
    await db.query("UPDATE public.availability_interests SET status='closed',notify_status='cancelled',updated_at=now() WHERE id=$1 AND status='collecting'",[current.id]);
    return result("De acuerdo. 😊 Si tienes otra consulta sobre el hospedaje, puedo ayudarte.");
   }
   const facts=extractFacts([message.text]);
   if(Object.keys(facts).length){
    const combined={...current,...facts};
    const still=missing(combined);
    await db.query("UPDATE public.availability_interests SET room_name=$2,reference_rate=$3,dates_text=$4,guests_text=$5,preferences_text=$6,status='new',updated_at=now() WHERE id=$1 AND status='collecting'",[current.id,combined.room_name,combined.reference_rate,combined.dates_text,combined.guests_text,combined.preferences_text]);
    return result(REGISTERED+(still.length?" Los datos faltantes podrán completarse con el administrador.":""));
   }
   if(consent(message.text))return result("Tu interés ya está registrado. "+ASK_PREFIX+missing(current).join(", ")+".");
  }
  if(consent(message.text)||directInterest(message.text))return result(REGISTERED);
  return null;
 }
 if(consent(message.text)){
  const prior=(await db.query("SELECT id,author,content,status,created_at FROM public.meta_messages WHERE channel=$1 AND external_user_id=$2 AND id<$3 AND author<>'system' AND message_type='text' ORDER BY id DESC LIMIT 1",[...key,incomingId])).rows[0];
  if(!prior||prior.author!=="assistant"||!["sent","delivered","read"].includes(prior.status)||!hasOffer(prior.content)||Date.now()-Date.parse(prior.created_at)>86400000)
    return result("Para ayudarte, dime cuál te interesa. 😊\n\n"+INVITE);
  // Only recent guest statements from this exchange. Do not reuse a previous
  // confirmed/closed lead or assume dates from an older stay.
  const earlier=(await db.query("SELECT content FROM public.meta_messages WHERE channel=$1 AND external_user_id=$2 AND author='client' AND id<$3 AND id>COALESCE((SELECT max(consent_message_id) FROM public.availability_interests WHERE channel=$1 AND external_user_id=$2),0) AND created_at>=now()-interval '24 hours' ORDER BY id DESC LIMIT 6",[...key,incomingId])).rows.reverse().map(x=>x.content);
  let recent=[];
  for(const t of earlier){if(/^(?:hola|buenas|hello|hi)[!?.\s]*$/i.test(String(t).trim()))recent=[];else recent.push(t);}
  const facts=extractFacts(recent);
  const offered=roomMatches(prior.content);
  if(offered.length===1){facts.room_name=offered[0].name;facts.reference_rate=offered[0].night;}
  if(offered.length>1 && facts.room_name && !offered.some(r=>r.name===facts.room_name)){delete facts.room_name;delete facts.reference_rate;}
  const needs=missing(facts);
  const inserted=await db.query("INSERT INTO public.availability_interests(channel,external_user_id,offer_message_id,consent_message_id,customer_name,room_name,reference_rate,dates_text,guests_text,preferences_text,status) VALUES($1,$2,$3,$4,(SELECT customer_name FROM public.meta_conversations WHERE channel=$1 AND external_user_id=$2 LIMIT 1),$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id",[...key,prior.id,incomingId,facts.room_name??null,facts.reference_rate??null,facts.dates_text??null,facts.guests_text??null,facts.preferences_text??null,needs.length?"collecting":"new"]);
  if(!inserted.rows.length)return result(REGISTERED);
  return result(needs.length?ASK_PREFIX+needs.join(", ")+". Si no tienes algún dato, puedes indicarlo después.":REGISTERED);
 }
 if(decline(message.text))return null;
 if(directInterest(message.text))return result(invitation(message.text));
 return null;
}
export async function addInterestInvitation(message,incomingId,reply,db=pool){
 if(!enabled()||!incomingId||!reply||!channelOK(message.channel))return reply;
 const key=[message.channel,message.externalUserId];
 const exists=(await db.query("SELECT 1 FROM public.availability_interests WHERE channel=$1 AND external_user_id=$2 AND "+openSQL+" LIMIT 1",key)).rows.length;
 if(exists)return reply;
 return offerForAnswer(message.text,reply);
}
const escape=v=>String(v??"Pendiente").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export function buildInterestEmail(row){
 const url="https://www.casahuespedespimentel.com/admin/solicitudes-disponibilidad?id="+encodeURIComponent(row.id);
 const phone=String(row.external_user_id??"").replace(/\D/g,"");
 const contact=row.channel==="whatsapp"&&/^\d{9,15}$/.test(phone)?"+"+phone:"Responder desde el panel";
 const fields=[["Cliente",row.customer_name||"Sin nombre confirmado"],["Canal",row.channel],["Contacto",contact],["Habitación",row.room_name],["Tarifa referencial por noche",row.reference_rate?"S/ "+row.reference_rate:"Pendiente"],["Fechas indicadas por el huésped",row.dates_text],["Huéspedes",row.guests_text],["Preferencias",row.preferences_text]];
 const html="<div style='font-family:Arial;color:#2b2118;max-width:640px;margin:auto'><h1 style='color:#003647'>Nueva solicitud de disponibilidad #"+escape(row.id)+"</h1><p>Señor Pepe, un huésped confirmó expresamente su interés. No se ha creado ni bloqueado una reserva.</p><table style='width:100%;border-collapse:collapse'>"+fields.map(([k,v])=>"<tr><th style='text-align:left;padding:10px;border-bottom:1px solid #ddd'>"+escape(k)+"</th><td style='padding:10px;border-bottom:1px solid #ddd'>"+escape(v||"Pendiente")+"</td></tr>").join("")+"</table><p>Verifique las fechas, capacidad, disponibilidad y tarifa final con el huésped.</p><p><a href='"+url+"' style='display:inline-block;background:#003647;color:white;padding:12px 20px;text-decoration:none'>Abrir solicitud en el panel</a></p></div>";
 return {subject:"Casa Huéspedes Pimentel | Solicitud de disponibilidad #"+row.id,html};
}
export async function sendInterestEmail(row,{fetchImpl=fetch,to=process.env.CHP_AVAILABILITY_EMAIL||env.hotelNotificationEmail}={}){
 if(!env.brevo.apiKey||!env.brevo.senderEmail||!to)throw Object.assign(new Error("Configuración de correo incompleta"),{definitive:true});
 const email=buildInterestEmail(row);
 const response=await fetchImpl("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{accept:"application/json","api-key":env.brevo.apiKey,"content-type":"application/json"},body:JSON.stringify({sender:{email:env.brevo.senderEmail,name:env.brevo.senderName},to:[{email:to}],subject:email.subject,htmlContent:email.html}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Object.assign(new Error("Proveedor HTTP "+response.status),{retryable:response.status===429,definitive:response.status>=400&&response.status<500});
 const body=await response.json();
 if(!body?.messageId)throw new Error("Aceptación sin identificador");
 return body.messageId;
}
export async function processInterestEmails(db=pool,send=sendInterestEmail){
 if(!enabled())return;
 await db.query("UPDATE public.availability_interests SET status='new',updated_at=now() WHERE status='collecting' AND collect_until<=now()");
 if(process.env.CHP_AVAILABILITY_EMAIL_ENABLED!=="true")return;
 // A lost response may already have been accepted by Brevo; do not resend
 // automatically when delivery is uncertain. Staff can review this in the panel.
 await db.query("UPDATE public.availability_interests SET notify_status='uncertain',last_error='Envío interrumpido; verificar proveedor',updated_at=now() WHERE notify_status='sending' AND locked_at<now()-interval '5 minutes'");
 for(let i=0;i<10;i++){
  const row=(await db.query("UPDATE public.availability_interests SET notify_status='sending',attempts=attempts+1,locked_at=now(),updated_at=now() WHERE id=(SELECT id FROM public.availability_interests WHERE status IN ('new','in_attention') AND notify_status='pending' AND next_attempt_at<=now() AND attempts<5 ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *")).rows[0];
  if(!row)break;
  try{
   const id=await send(row);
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
     AND position($3 in o.content)>0 AND m.author='client' AND m.channel=s.channel AND m.external_user_id=s.external_user_id
     AND (c.handoff_resolved_at IS NULL OR c.handoff_resolved_at<=m.created_at)`,[row.id,id,INVITE]);
  }catch(e){
   const status=e.retryable&&row.attempts<5?"pending":e.definitive?"failed":"uncertain";
   await db.query("UPDATE public.availability_interests SET notify_status=$2,last_error=$3,next_attempt_at=now()+($4::int*interval '1 minute'),locked_at=NULL,updated_at=now() WHERE id=$1 AND notify_status='sending'",[row.id,status,e.retryable?"Límite temporal del proveedor":e.definitive?"Proveedor rechazó el correo":"Confirmación de envío incierta",Math.min(30,2**row.attempts)]);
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
