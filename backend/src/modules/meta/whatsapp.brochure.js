// Brochure delivery is separate from booking and the AI text reply.
const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const BROCHURE_FILENAME = "Casa_Huespedes_Pimentel_Revista_V8.pdf";
const BROCHURE_CHANNELS = new Set(["whatsapp", "instagram", "facebook"]);
export function brochureConfig(source = process.env, channel = "whatsapp") {
  if (!BROCHURE_CHANNELS.has(channel) || source.WHATSAPP_BROCHURE_ENABLED !== "true") return null;
  if (channel !== "whatsapp" && source[channel.toUpperCase() + "_BROCHURE_ENABLED"] === "false") return null;
  try {
    const url = new URL(source.WHATSAPP_BROCHURE_URL || "");
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return {url: url.href, filename: BROCHURE_FILENAME};
  } catch { return null; }
}
export function explicitBrochureRequest(value) {
  const text = normalize(value);
  if (/\b(?:no|nunca|deja de)\s+(?:me\s+)?(?:mandes|envies|quiero|necesito|enviar|mandar)\b/.test(text)) return false;
  // Additional information is an explicit opt-in; a greeting or ordinary rate query is not.
  const additionalInfo = /\b(?:mas\s+(?:informacion|info|detalles)|informacion\s+(?:adicional|detallada)|more\s+(?:information|info|details))\b/;
  const infoRequest = /\b(?:quiero|quisiera|deseo|necesito|gustaria|puedes|podrias|pueden|podrian|puede|brinda\w*|envia\w*|manda\w*|comparte\w*|pasa\w*|dame|por favor|please|want|need|can i|could i|can you|could you)\b/;
  const bareInfoRequest = /^(?:[\s¡¿!?,.]*)(?:(?:hola|buenas|buenos dias|buenas tardes|buenas noches)[\s¡¿!?,.]+)?(?:mas\s+(?:informacion|info|detalles)|informacion\s+(?:adicional|detallada)|more\s+(?:information|info|details))\b/;
  const tail = text.split(additionalInfo).at(-1).replace(/[.!?,¡¿]/g, " ").trim().replace(/\s+/g, " ");
  const generic = /^(?:(?:del hotel|del hospedaje|sobre el hospedaje|de casa huespedes|about the hotel) ?)?(?:por favor|please|gracias)?$/;
  if (generic.test(tail) && additionalInfo.test(text) && !/\bno\s+(?:tengo|tenemos|hay|me interesa|me hace falta|hace falta|requiero)\b/.test(text) &&
      (infoRequest.test(text) || bareInfoRequest.test(text))) return true;
  return /\b(?:revista|folleto|brochure|catalogo|pdf)\b/.test(text) &&
    (/\b(?:envia\w*|manda\w*|comparte\w*|pasa\w*|quiero|deseo|necesito|puedes|tienes|tienen|ver|descargar|send|share|envoyez|envoyer|partagez|enviar|enviem|quero|gostaria|voudrais|veux)\b/.test(text) ||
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
// Messenger/Instagram webhook timestamps are milliseconds, not seconds.
// Require the configured business account from the signed incoming webhook.
export function validSocialBrochureInbound(message, accountId, now = Date.now()) {
  const timestamp = Number(message?.timestamp);
  return ["instagram", "facebook"].includes(message?.channel) &&
    message.messageType === "text" && Boolean(message.externalUserId && message.businessAccountId && accountId) &&
    String(message.businessAccountId) === String(accountId) &&
    Number.isFinite(timestamp) && timestamp > 0 && now - timestamp >= -60000 &&
    now - timestamp < 23 * 60 * 60 * 1000;
}
export function socialBrochurePayload(channel, externalUserId, config) {
  if (!["instagram", "facebook"].includes(channel)) throw new Error("Canal de revista no válido.");
  return {
    ...(channel === "facebook" ? {messaging_type:"RESPONSE"} : {}),
    recipient:{id:externalUserId},
    message:{attachment:{type:"file",payload:{url:config.url}}}
  };
}
// Send only after an explicit request for the brochure or additional information.
// Requests are independent; the same inbound event cannot send twice.
// An uncertain prior attempt is not replayed automatically.
export async function claimBrochure({db, message, primaryId, config, explicit, greeting = false}) {
  const channel = message.channel || "whatsapp";
  if (!explicit || !BROCHURE_CHANNELS.has(channel) || !db?.connect || !primaryId) return null;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      ["chp-brochure:" + channel + ":" + message.externalUserId]);
    const {rows} = await client.query(
      `SELECT primary_reply.in_reply_to_message_id AS incoming_id,
         EXISTS (
           SELECT 1 FROM meta_messages AS previous
           WHERE previous.channel=$4
             AND previous.external_user_id=$1
             AND previous.direction='incoming'
             AND previous.id < incoming.id
             AND COALESCE(previous.meta_timestamp, previous.created_at) >
                 COALESCE(incoming.meta_timestamp, incoming.created_at) - INTERVAL '24 hours'
         ) AS continuing_conversation,
         EXISTS (
           SELECT 1 FROM meta_messages AS document
           WHERE document.channel=$4
             AND document.external_user_id=$1
             AND document.direction='outgoing'
             AND document.author='system'
             AND document.message_type='document'
             AND document.in_reply_to_message_id=$2
         ) AS already_claimed
       FROM meta_messages AS primary_reply
       JOIN meta_messages AS incoming ON incoming.id=primary_reply.in_reply_to_message_id
       WHERE primary_reply.id=$2 AND primary_reply.channel=$4
         AND primary_reply.external_user_id=$1
         AND primary_reply.direction='outgoing' AND primary_reply.author='assistant'
         AND incoming.channel=$4 AND incoming.external_user_id=$1
         AND incoming.direction='incoming' AND incoming.meta_message_id=$3`,
      [message.externalUserId, primaryId, message.messageId, channel]);
    const state = rows[0];
    if (!state || state.already_claimed) {
      await client.query("COMMIT");
      return null;
    }
    const result = await client.query(
      `INSERT INTO meta_messages
         (channel,external_user_id,direction,author,message_type,content,status,
          meta_timestamp,in_reply_to_message_id)
       VALUES ($4,$1,'outgoing','system','document',$2,'pending',NOW(),$3)
       RETURNING id,content,author,status`,
      [message.externalUserId,config.url,primaryId,channel]);
    await client.query("COMMIT");
    return result.rows[0] || null;
  } catch (error) {
    await client.query("ROLLBACK").catch(()=>{});
    throw error;
  } finally { client.release(); }
}

// For first direct commercial inquiries, show the existing welcome before the answer.
// Never use this to override scope checks or human handoff.
export async function isNewBrochureConversation(db, message, incomingId) {
  const channel = message.channel || "whatsapp";
  if (!BROCHURE_CHANNELS.has(channel) || !db?.query || !incomingId) return false;
  const {rows} = await db.query(
    `SELECT NOT EXISTS (
       SELECT 1 FROM meta_messages AS previous
       WHERE previous.channel=$4 AND previous.external_user_id=$1
         AND previous.direction='incoming' AND previous.id < incoming.id
         AND COALESCE(previous.meta_timestamp,previous.created_at) >
             COALESCE(incoming.meta_timestamp,incoming.created_at) - INTERVAL '24 hours'
     ) AS new_conversation
     FROM meta_messages AS incoming
     WHERE incoming.id=$2 AND incoming.channel=$4
       AND incoming.external_user_id=$1 AND incoming.direction='incoming'
       AND incoming.meta_message_id=$3`,
    [message.externalUserId,incomingId,message.messageId,channel]);
  return rows[0]?.new_conversation === true;
}
