// Brochure delivery is separate from booking and the AI text reply.
const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const BROCHURE_FILENAME = "Casa_Huespedes_Pimentel_Revista_V8.pdf";
export function brochureConfig(source = process.env) {
  if (source.WHATSAPP_BROCHURE_ENABLED !== "true") return null;
  try {
    const url = new URL(source.WHATSAPP_BROCHURE_URL || "");
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return {url: url.href, filename: BROCHURE_FILENAME};
  } catch { return null; }
}
export function explicitBrochureRequest(value) {
  const text = normalize(value);
  if (/\b(?:no|nunca|deja de)\s+(?:me\s+)?(?:mandes|envies|quiero|necesito|enviar|mandar)\b/.test(text)) return false;
  return /\b(?:revista|folleto|brochure|catalogo|pdf)\b/.test(text) &&
    (/\b(?:envia\w*|manda\w*|comparte\w*|pasa\w*|quiero|deseo|necesito|puedes|tienes|tienen|ver|descargar|send|share)\b/.test(text) ||
      /^(?:la |el )?(?:revista|folleto|brochure|catalogo|pdf)[?!. ]*$/.test(text));
}
export function validBrochureInbound(message, senderId, now = Date.now()) {
  const timestamp = Number(message?.timestamp) * 1000;
  return message?.channel === "whatsapp" && message.messageType === "text" &&
    Boolean(message.externalUserId && message.phoneNumberId && senderId) &&
    String(message.phoneNumberId) === String(senderId) &&
    Number.isFinite(timestamp) && timestamp > 0 && now - timestamp >= -60000 &&
    now - timestamp < 23 * 60 * 60 * 1000;
}
export function brochureDocumentPayload(recipient, config) {
  return { messaging_product: "whatsapp", recipient_type: "individual", ...recipient,
    type: "document", document: { link: config.url, filename: config.filename,
      caption: "Conoce Casa Huéspedes Pimentel: habitaciones, servicios, horarios y guía turística. 🌊" }};
}
// Durable claim uses the existing message table. One claim per incoming reply,
// at most one automatic brochure per 24 hours, even with concurrent webhooks.
// Explicit requests can resend after one minute. A pending claim after a crash
// is not retried automatically because the provider may already have accepted it.
export async function claimBrochure({db, message, primaryId, config, explicit}) {
  if (!db?.connect || !primaryId) return null;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      ["chp-brochure:" + message.externalUserId]);
    const {rows} = await client.query(
      `SELECT id FROM meta_messages WHERE channel='whatsapp' AND external_user_id=$1
         AND direction='outgoing' AND author='system' AND message_type='document'
         AND (in_reply_to_message_id=$2 OR
              created_at >= NOW() - ($3::int * INTERVAL '1 minute'))
       LIMIT 1`,
      [message.externalUserId, primaryId, explicit ? 1 : 1440]);
    if (rows.length) { await client.query("COMMIT"); return null; }
    const result = await client.query(
      `INSERT INTO meta_messages
         (channel,external_user_id,direction,author,message_type,content,status,
          meta_timestamp,in_reply_to_message_id)
       VALUES ('whatsapp',$1,'outgoing','system','document',$2,'pending',NOW(),$3)
       RETURNING id,content,author,status`,
      [message.externalUserId,config.url,primaryId]);
    await client.query("COMMIT");
    return result.rows[0] || null;
  } catch (error) {
    await client.query("ROLLBACK").catch(()=>{});
    throw error;
  } finally { client.release(); }
}
