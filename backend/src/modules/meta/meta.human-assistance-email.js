import { env } from "../../config/env.js";
import { pool } from "../../config/db.js";

const escapeHtml = (value) => String(value ?? "Sin datos")
  .replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);

const clean = (value, limit = 1200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

export function buildHumanAssistanceEmail({ channel, externalUserId, customerName, messages = [] }) {
  const panelUrl = "https://www.casahuespedespimentel.com/admin/mensajes?channel=" +
    encodeURIComponent(channel) + "&contact=" + encodeURIComponent(externalUserId);
  const recent = messages.slice(-8);
  const summary = recent.length
    ? recent.map((item) => (item.direction === "incoming" ? "Huésped: " : "Equipo: ") + clean(item.content)).join("\n")
    : "No hay mensajes de texto recientes disponibles.";
  const latestQuestion = [...recent].reverse().find((item) => item.direction === "incoming")?.content || "No identificada";
  const phone = String(externalUserId ?? "").replace(/\D/g, "");
  const validWhatsApp = channel === "whatsapp" && /^[1-9]\d{8,14}$/.test(phone);
  const draftText = "Hola, le saluda Pepe, de Casa Huéspedes Pimentel. ¿Con quién tengo el gusto? Cuénteme, ¿en qué puedo ayudarle?";
  const draftUrl = validWhatsApp ? "https://wa.me/" + phone + "?text=" + encodeURIComponent(draftText) : null;
  const transcript = summary.split("\n").map(escapeHtml).join("<br>");
  const html = "<div style='font-family:Arial,sans-serif;color:#263238;max-width:680px;margin:auto'>" +
    "<h1 style='color:#003647'>Solicitud de atención humana</h1>" +
    "<p>Un huésped pidió hablar con una persona. La conversación quedó en modo manual.</p>" +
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

export async function sendHumanAssistanceEmail(message, db = pool, fetchImpl = fetch) {
  const to = process.env.CHP_AVAILABILITY_EMAIL || env.hotelNotificationEmail;
  if (!env.brevo.apiKey || !env.brevo.senderEmail || !to) {
    throw new Error("Configuración de correo incompleta");
  }
  const result = await db.query(
    `SELECT direction, content
     FROM public.meta_messages
     WHERE channel = $1 AND external_user_id = $2
       AND direction IN ('incoming', 'outgoing') AND author IN ('client', 'assistant', 'admin')
     ORDER BY COALESCE(meta_timestamp, created_at), id DESC
     LIMIT 8`,
    [message.channel, message.externalUserId]
  );
  const data = buildHumanAssistanceEmail({
    channel: message.channel,
    externalUserId: message.externalUserId,
    customerName: message.customerName,
    messages: result.rows.reverse(),
  });
  const response = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { accept: "application/json", "api-key": env.brevo.apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      sender: { email: env.brevo.senderEmail, name: env.brevo.senderName },
      to: [{ email: to }],
      subject: data.subject,
      htmlContent: data.html,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Proveedor de correo HTTP " + response.status);
  return response.json();
}
