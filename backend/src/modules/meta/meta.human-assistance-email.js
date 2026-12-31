import { isHumanAssistanceRequest, isHumanContactConfirmation } from "../ai/ai.human-assistance.js";
import { contactIntent, followUpKind } from "../ai/ai.contact-intent.js";
import { extractFacts } from "../availabilityInterest/interest.logic.js";
const escapeHtml = (value) => String(value ?? "Sin datos")
  .replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);

const clean = (value, limit = 1200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

export function buildHumanAssistanceEmail({ channel, externalUserId, customerName, messages = [] }) {
  const panelUrl = "https://www.casahuespedespimentel.com/admin/mensajes?channel=" +
    encodeURIComponent(channel) + "&contact=" + encodeURIComponent(externalUserId);
  const recent = messages.slice(-8);
  const guest = recent.filter(m => m.direction === "incoming").map(m => clean(m.content, 350));
  const facts = extractFacts(guest);
  const details = [facts.room_name, facts.dates_text, facts.guests_text, facts.preferences_text].filter(Boolean);
  const relevant = guest.filter(t => !isHumanContactConfirmation(t) &&
    (!isHumanAssistanceRequest(t) || /(?:precio|reserva|tarifa|pago|habitación|disponibilidad|fecha|mascota|ingreso|salida)/i.test(t)) &&
    !/^(hola|buenas|gracias|buenos días|buenas tardes)[.! ]*$/i.test(t));
  const latestQuestion = [...relevant].reverse().find(t => /[¿?]/.test(t)) ||
    relevant.at(-1) || "Pidió atención humana sin precisar otra consulta.";
  // A follow-up (e.g. "por WhatsApp") must not replace the request in the email.
  const requestIndex=guest.findLastIndex(text=>contactIntent(text).authorized ||
    /\b(?:reservar|reserva|alojamiento|hospedaje)\b/i.test(text));
  const hasDetails=requestIndex>=0 && requestIndex<guest.length-1;
  const summary = [
    details.length ? "Estadía mencionada: " + details.join(" · ") : "",
    ...(!hasDetails ? relevant.filter(t => t !== latestQuestion).slice(-2) : [])
      .map(t => "Huésped: " + t),
    ...recent.filter(m => m.direction === "outgoing").slice(-1).map(m => "Última respuesta: " + clean(m.content, 450)),
    "Solicitud: " + (guest.at(requestIndex) || "Atención humana"),
    ...(requestIndex<0 ? [] : guest.slice(requestIndex+1)).map(t=>"Dato posterior: "+t),
  ].filter(Boolean).join("\n");
  const phone = String(externalUserId ?? "").trim().replace(/^\+/, "");
  const validWhatsApp = channel === "whatsapp" && /^[1-9]\d{8,14}$/.test(phone);
  const draftText = "Hola, le saluda Pepe, de Casa Huéspedes Pimentel. ¿Con quién tengo el gusto? Cuénteme, ¿en qué puedo ayudarle?";
  const draftUrl = validWhatsApp ? "https://wa.me/" + phone + "?text=" + encodeURIComponent(draftText) : null;
  const transcript = summary.split("\n").map(escapeHtml).join("<br>");
  const html = "<div style='font-family:Arial,sans-serif;color:#263238;max-width:680px;margin:auto'>" +
    "<h1 style='color:#003647'>Solicitud de atención humana</h1>" +
    "<p>Revisar la solicitud del huésped desde el panel. Si requiere una propuesta personalizada, completar los datos pendientes por el chat.</p>" +
    "<p><b>Cliente:</b> " + escapeHtml(customerName || "Sin nombre confirmado") +
    "<br><b>Canal:</b> " + escapeHtml(channel) +
    "<br><b>Contacto:</b> " + escapeHtml(externalUserId) +
    "<br><b>Última duda:</b> " + escapeHtml(latestQuestion) + "</p>" +
    "<h2>Resumen reciente</h2><div style='padding:14px;background:#f5f5f2;border-radius:8px'>" + transcript + "</div>" +
    "<p><a href='" + escapeHtml(panelUrl) + "' style='display:inline-block;background:#003647;color:white;padding:13px 18px;text-decoration:none;border-radius:6px;font-weight:bold'>Abrir conversación en el panel</a></p>" +
    (draftUrl ? "<p><a href='" + escapeHtml(draftUrl) + "' style='display:inline-block;background:#167944;color:white;padding:13px 18px;text-decoration:none;border-radius:6px;font-weight:bold'>Preparar respuesta por WhatsApp</a></p><p style='font-size:12px;color:#52605a'>El mensaje queda como borrador y debe revisarse y enviarse manualmente.</p>" : "") +
    "</div>";
  return { subject: "Casa Huéspedes Pimentel | Atención humana solicitada", html };
}

// One statement owns both effects. A retry always uses the original inbound
// id, even when a later detail changes the validated end of the transcript.
export async function enqueueHumanAssistanceEmail(message, incomingId, db, throughId=incomingId, grantId=null) {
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
     INSERT INTO public.human_assistance_emails (id)
     SELECT id FROM takeover ON CONFLICT (id) DO NOTHING RETURNING id`,
    [incomingId,message.channel,message.externalUserId,throughId,grantId]);
  return result.rowCount===1;
}

export async function loadHumanAssistanceEmail(id, db) {
  // Include the complementary details, but never treat a later cancellation
  // or staff intervention as more context for an email about to leave.
  const { rows } = await db.query(
    `SELECT src.channel, src.external_user_id, c.customer_name, c.handoff_active,
            m.direction, m.content, m.message_type, m.author,
            m.id=src.id AS original, m.id>src.id AS subsequent,
            m.created_at>q.created_at AS after_enqueue
     FROM public.meta_messages src
     JOIN public.human_assistance_emails q ON q.id=src.id
     JOIN public.meta_conversations c USING (channel, external_user_id)
     JOIN public.meta_messages m ON m.channel=src.channel AND m.external_user_id=src.external_user_id
       AND m.created_at>=src.created_at-interval '24 hours'
       AND (m.author IN ('client','admin') OR (m.author='assistant' AND m.id<src.id))
     WHERE src.id=$1 AND src.author='client'
     ORDER BY m.id DESC LIMIT 8`, [id]);
  if (!rows.length) throw new Error("Solicitud sin historial");
  const {channel,external_user_id,customer_name,handoff_active}=rows[0];
  const messages=rows.reverse();
  const original=messages.find(m=>m.original);
  if(handoff_active===false || (messages.some(m=>m.subsequent) && !original))return null;
  let context=original?.content || "";
  for(const m of messages){
    if(!m.subsequent)continue;
    if(m.author!=="client" || m.message_type!=="text")return null;
    const kind=followUpKind(m.content,context);
    // Ambiguous preferences are accepted only in the already reviewed batch.
    if(kind!=="detail" && (m.after_enqueue || !["time","channel"].includes(kind)))return null;
    context+="\n"+m.content;
  }
  return buildHumanAssistanceEmail({channel,externalUserId:external_user_id,customerName:customer_name,messages});
}
