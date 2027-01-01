import { isHumanAssistanceRequest, isHumanContactConfirmation } from "../ai/ai.human-assistance.js";
import { contactIntent, followUpKind, contactPlan, stayText, joinChannelChange } from "../ai/ai.contact-intent.js";
import { extractFacts } from "../availabilityInterest/interest.logic.js";
const escapeHtml = (value) => String(value ?? "Sin datos")
  .replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);

const clean = (value, limit = 1200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

function isCourtesy(content){
  return /^(?:(?:muchas |mil )?gracias|ok|perfecto|de acuerdo)[.! ]*$/i.test(String(content).trim());
}

function contactTurns(rows){
  const turns=[];
  const clientText=m=>m && (!m.author || m.author==="client") && (!m.message_type || m.message_type==="text");
  for(let i=0;i<rows.length;i++){
    const current=rows[i],next=rows[i+1];
    const combined=clientText(current) && clientText(next) && joinChannelChange(current.content,next.content);
    if(combined){
      turns.push({...next,content:combined});
      i++;
    }else turns.push(current);
  }
  return turns;
}

export function buildHumanAssistanceEmail({ channel, externalUserId, customerName, messages = [], plan }) {
  const panelUrl = "https://www.casahuespedespimentel.com/admin/mensajes?channel=" +
    encodeURIComponent(channel) + "&contact=" + encodeURIComponent(externalUserId);
  const original=messages.find(m=>m.original);
  // Keep the request and all substantive follow-ups in chronological order.
  // Never let acknowledgments evict a name, date or contact restriction.
  const acknowledgments=new Set();
  const recent=original ? messages.filter(m=>{
    if(!m.subsequent || !isCourtesy(m.content))return true;
    const key=m.content.toLowerCase().replace(/[.! ]+/g,"");
    if(acknowledgments.has(key))return false;
    acknowledgments.add(key);
    return true;
  }) : messages.slice(-8);
  const guest = recent.filter(m => m.direction === "incoming").map(m => clean(m.content, 350));
  const context=plan ?? contactPlan(original ? [original.content,
    ...contactTurns(messages.filter(m=>m.subsequent)).map(m=>m.content)] : guest);
  const {preference,schedule,fields}=context;
  const verifyName=context.conflicts.has("name");
  const facts = extractFacts(guest.map(stayText));
  const details = [facts.room_name, facts.dates_text, facts.guests_text, facts.preferences_text].filter(Boolean);
  const relevant = guest.filter(t => !isHumanContactConfirmation(t) &&
    (!isHumanAssistanceRequest(t) || /(?:precio|reserva|tarifa|pago|habitación|disponibilidad|fecha|mascota|ingreso|salida)/i.test(t)) &&
    !/^(hola|buenas|gracias|buenos días|buenas tardes)[.! ]*$/i.test(t));
  const latestQuestion = [...relevant].reverse().find(t => /[¿?]/.test(t)) ||
    relevant.at(-1) || "Pidió atención humana sin precisar otra consulta.";
  // A follow-up (e.g. "por WhatsApp") must not replace the request in the email.
  const requestIndex=original ? recent.filter(m=>m.direction==="incoming").indexOf(original) : guest.findLastIndex(text=>contactIntent(text).authorized ||
    /\b(?:reservar|reserva|alojamiento|hospedaje)\b/i.test(text));
  const hasDetails=requestIndex>=0 && requestIndex<guest.length-1;
  const summary = [
    details.length ? "Estadía mencionada: " + details.join(" · ") : "",
    ...(hasDetails ? guest.slice(0,requestIndex).filter(t=>/reserv|alojamiento|hospedaje/i.test(t)).slice(-1).map(t=>"Consulta previa: "+t) : []),
    ...(!hasDetails ? relevant.filter(t => t !== latestQuestion).slice(-2) : [])
      .map(t => "Huésped: " + t),
    ...recent.filter(m => m.direction === "outgoing").slice(-1).map(m => "Última respuesta: " + clean(m.content, 450)),
    "Solicitud: " + (guest.at(requestIndex) || "Atención humana"),
    ...(requestIndex<0 ? [] : guest.slice(requestIndex+1)).map(t=>"Dato posterior: "+t),
  ].filter(Boolean).join("\n");
  const phone = String(externalUserId ?? "").trim().replace(/^\+/, "");
  const validWhatsApp = channel === "whatsapp" && /^[1-9]\d{8,14}$/.test(phone);
  const draftText = "Hola, le saluda Pepe, de Casa Huéspedes Pimentel. ¿Con quién tengo el gusto? Cuénteme, ¿en qué puedo ayudarle?";
  const draftUrl = validWhatsApp && !preference && !verifyName && fields.mode!=="voice" && !["email","chat"].includes(fields.medium) ? "https://wa.me/" + phone + "?text=" + encodeURIComponent(draftText) : null;
  const transcript = summary.split("\n").map(escapeHtml).join("<br>");
  const html = "<div style='font-family:Arial,sans-serif;color:#263238;max-width:680px;margin:auto'>" +
    "<h1 style='color:#003647'>Solicitud de atención humana</h1>" +
    "<p>Revisar la solicitud del huésped desde el panel. Si requiere una propuesta personalizada, completar los datos pendientes por el chat.</p>" +
    (verifyName ? "<p><b>Confirmar el nombre en el chat antes de contactar. Se indicaron nombres distintos.</b></p>" : "") +
    "<p><b>Cliente:</b> " + escapeHtml(verifyName ? "Por confirmar" : customerName || "Sin nombre confirmado") +
    "<br><b>Canal:</b> " + escapeHtml(channel) +
    "<br><b>Contacto:</b> " + escapeHtml(externalUserId) +
    "<br><b>Última duda:</b> " + escapeHtml(latestQuestion) + "</p>" +
    (preference ? "<p><b>Cambio de canal solicitado:</b> "+escapeHtml(preference)+"</p>" : "") +
    (schedule.length ? "<p><b>Horario de contacto indicado:</b> "+escapeHtml(schedule.join(" · "))+"</p>" : "") +
    "<h2>Resumen reciente</h2><div style='padding:14px;background:#f5f5f2;border-radius:8px'>" + transcript + "</div>" +
    "<p><a href='" + escapeHtml(panelUrl) + "' style='display:inline-block;background:#003647;color:white;padding:13px 18px;text-decoration:none;border-radius:6px;font-weight:bold'>Abrir conversación en el panel</a></p>" +
    (draftUrl ? "<p><a href='" + escapeHtml(draftUrl) + "' style='display:inline-block;background:#167944;color:white;padding:13px 18px;text-decoration:none;border-radius:6px;font-weight:bold'>Preparar respuesta por WhatsApp</a></p><p style='font-size:12px;color:#52605a'>El mensaje queda como borrador y debe revisarse y enviarse manualmente.</p>" : "") +
    "</div>";
  return { subject: "Casa Huéspedes Pimentel | Atención humana solicitada", html };
}

// One statement owns both effects. A retry always uses the original inbound
// id, even when a later detail changes the validated end of the transcript.
export async function enqueueHumanAssistanceEmail(message, incomingId, db, throughId=incomingId, grantId=null, reason="guest_request", reviewOnly=false) {
  const result=await db.query(
    `WITH takeover AS (
       UPDATE public.meta_conversations c
          SET handoff_active=true, handoff_requested_at=now(), handoff_resolved_at=NULL, updated_at=now()
         FROM public.meta_messages src, public.meta_attention_settings s
        WHERE src.id=$1 AND src.channel=$2 AND src.external_user_id=$3
          AND src.author='client' AND src.direction='incoming'
          AND c.channel=src.channel AND c.external_user_id=src.external_user_id
          AND NOT c.handoff_active AND NOT c.paused_by_general AND c.resolved_at IS NULL
          AND s.singleton AND s.manual_default AND c.handoff_resolved_at>s.updated_at
          AND c.handoff_resolved_at=$5::timestamptz
          AND src.created_at>=c.handoff_resolved_at
          AND (src.meta_timestamp IS NULL OR src.meta_timestamp>=c.handoff_resolved_at)
          AND NOT EXISTS (SELECT 1 FROM public.human_assistance_emails WHERE id=src.id)
          AND NOT EXISTS (
            SELECT 1 FROM public.meta_messages n
             WHERE n.channel=c.channel AND n.external_user_id=c.external_user_id
               AND n.id>$4 AND (n.direction='incoming' OR n.author='admin'))
       RETURNING src.id
     )
     INSERT INTO public.human_assistance_emails (id, reviewed_through_id, request_kind, notify_status)
     SELECT id, $4, $6, CASE WHEN $7::boolean THEN 'review' ELSE 'pending' END FROM takeover ON CONFLICT (id) DO NOTHING RETURNING id`,
    [incomingId,message.channel,message.externalUserId,throughId,grantId,reason,reviewOnly]);
  return result.rowCount===1;
}

export async function classifyUpdates(review,message,reason,fragments){
  try {
    const labels=await review({channel:message.channel,externalUserId:message.externalUserId,reason,fragments});
    return Array.isArray(labels) && labels.length===fragments.length ? labels : null;
  }catch{
    return null;
  }
}

// Scan every turn, even after a pause. A later explicit withdrawal takes
// precedence. Only unreviewed preferences need a semantic decision.
export async function assessFollowUps(message,rows,review,reason){
  let text=message.text || "", status="ready";
  const checks=[];
  let unresolvedDetail=false;
  const turns=contactTurns(rows);
  for(const row of turns){
    if(row.author && row.author!=="client"){status="superseded";continue;}
    if(row.message_type && row.message_type!=="text"){
      if(status==="ready")status="review";
      continue;
    }
    const kind=followUpKind(row.content,message.text?text:"");
    if(kind==="withdraw")return {status:"cancelled"};
    if((kind==="block" || kind==="unknown") &&
       /^(?:soy|me llamo|mi nombre es|a las?|a partir de las?|despu[eé]s de las?)\s/i.test(String(row.content).trim())){
      unresolvedDetail=true;
    }
    if(!["time","channel","detail"].includes(kind) && status==="ready")status="review";
    const verified=row.after_enqueue===false;
    checks.push({kind:verified?"detail":kind,content:row.content});
    if(status==="ready")text+="\n"+row.content;
  }
  if(status!=="ready")return {status,reviewOnly:status==="review" && unresolvedDetail};
  // A special stay still needs staff review if only the names disagree.
  // Never bypass a conflict in the contact medium, number or schedule.
  const plan=contactPlan([message.text,...turns.map(row=>row.content)]);
  if([...plan.conflicts].some(key=>key!=="name" || reason!=="special_stay")){
    return {status:"review",reviewOnly:reason==="special_stay" ||
      ["name","hour","phone"].some(key=>plan.conflicts.has(key))};
  }
  let reviewed=false;
  for(let offset=0;offset<checks.length;offset+=7){
    const batch=checks.slice(offset,offset+7);
    if(batch.every(x=>x.kind==="detail"))continue;
    if(!message.text)return {status:"review"};
    reviewed=true;
    const labels=await classifyUpdates(review,message,reason,
      batch.map(x=>x.kind==="detail"?"[dato]":x.content));
    if(!labels)return {status:"review"};
    if(labels.includes("withdraw"))return {status:"cancelled"};
    if(batch.some((x,i)=>labels[i]!== (x.kind==="detail"?"other":x.kind)))return {status:"review"};
  }
  return {status,text,reviewed,plan};
}

// The request is always selected by its own id. Only the optional context
// preceding it is limited. The summary never gates consent.
export async function prepareHumanAssistanceEmail(id,db,review){
  const read=async()=> (await db.query(
    `SELECT src.channel, src.external_user_id, c.customer_name, c.handoff_active,
            c.resolved_at, q.request_kind, m.id, m.direction, m.content, m.message_type, m.author,
            m.id=src.id AS original, m.id>src.id AS subsequent,
            m.id>COALESCE(q.reviewed_through_id,src.id) AS after_enqueue
       FROM public.meta_messages src
       JOIN public.human_assistance_emails q ON q.id=src.id
       JOIN public.meta_conversations c USING (channel, external_user_id)
       JOIN LATERAL (
         (SELECT id,direction,content,message_type,author FROM public.meta_messages
           WHERE channel=src.channel AND external_user_id=src.external_user_id
             AND id<src.id AND created_at>=src.created_at-interval '24 hours'
             AND author IN ('client','admin','assistant') ORDER BY id DESC LIMIT 7)
         UNION ALL
         SELECT id,direction,content,message_type,author FROM public.meta_messages
           WHERE channel=src.channel AND external_user_id=src.external_user_id
             AND id>=src.id AND (direction='incoming' OR author='admin')
       ) m ON TRUE
      WHERE src.id=$1 AND src.author='client'
      ORDER BY m.id DESC`,[id])).rows;
  let rows=await read();
  for(let pass=0;pass<2;pass++){
    if(!rows.length)throw new Error("Solicitud sin historial");
    const original=rows.find(m=>m.original);
    if(!original)return {status:"review"};
    if(original.handoff_active===false || original.resolved_at)return {status:"superseded"};
    const messages=rows.slice().reverse();
    const message={channel:original.channel,externalUserId:original.external_user_id,text:original.content};
    const decision=await assessFollowUps(message,messages.filter(m=>m.subsequent),review,original.request_kind);
    if(decision.status!=="ready")return decision;
    // Route exceptionally long histories to the panel instead of silently
    // truncating guest instructions or creating an unbounded email.
    if(messages.filter(m=>m.subsequent && !isCourtesy(m.content)).length>60)return {status:"review"};
    if(decision.reviewed){
      const latest=await read();
      if(JSON.stringify(rows)!==JSON.stringify(latest)){rows=latest;continue;}
    }
    return {status:"ready",email:buildHumanAssistanceEmail({
      ...message,customerName:original.customer_name,messages,plan:decision.plan
    })};
  }
  return {status:"review"};
}

export async function loadHumanAssistanceEmail(id,db,review){
  return (await prepareHumanAssistanceEmail(id,db,review)).email ?? null;
}
