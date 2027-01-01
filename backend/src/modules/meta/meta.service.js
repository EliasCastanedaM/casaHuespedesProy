import {contactIntent,contactPaused,preservesContact,followUpKind,conflictingContactDetails,ambiguousRestriction,joinChannelChange} from "../ai/ai.contact-intent.js";
import {approvedLimits, explicitExcess, specialStay} from "../ai/ai.special-stay.js";
import {getHotelGuestPolicyRulesService} from "../services/hotelPolicy.service.js";
import { individualGrant } from "./individual-ai.js";
import {guestLanguage, localized, variants} from "../ai/guest-language.js";
import { interestTurn, addInterestInvitation } from "../availabilityInterest/interest.service.js";
import { enabled as availabilityInterestEnabled, INVITE, hasOffer, directInterest, isStayFactFragment } from "../availabilityInterest/interest.logic.js";
import { consultationEnabled } from "../ai/ai.consultation.js";
import { withAssistantEmoji } from "../ai/ai.presentation.js";
import { SERVICES_PAGE_URL, SERVICES_IMAGE_URL, classifyServiceInquiry } from "../ai/ai.services-info.js";
import crypto from "node:crypto";
import { getGeneralAttention } from "./meta.attention.js";
import { brochureConfig, explicitBrochureRequest, validBrochureInbound, brochureDocumentPayload, claimBrochure, isNewBrochureConversation, validSocialBrochureInbound, socialBrochurePayload } from "./whatsapp.brochure.js";
import { env } from "../../config/env.js";
import { enqueueHumanAssistanceEmail, assessFollowUps, classifyUpdates } from "./meta.human-assistance-email.js";
import { pool } from "../../config/db.js";
import {
  generateAiReply, reviewContact, reviewFollowUps,
  updateGlobalReservationContextForHandoff,
} from "../ai/ai.service.js";
import { globalAssistantWelcome } from "../ai/ai.guest-rules.js";
import { isOpeningGreetingOnly } from "../ai/ai.pricing.js";
import {
  HUMAN_ASSISTANCE_OFFER, HUMAN_ASSISTANCE_REPLY, SPECIFIC_INQUIRY_REPLY,
  isHumanContactConfirmation, isContinueWithAiConfirmation,
  isReservationContactRequest, reservationChoiceOffer, reservationContinueReply, reservationChoiceAction,
} from "../ai/ai.human-assistance.js";
import {
  sendInstagramMessageParts,
  sendInstagramMetaReply,
  sendInstagramNativeMessage,
  splitInstagramMessage,
  instagramDeliveryParts,
} from "./instagram.transport.js";

const META_CHANNELS = new Set(["whatsapp", "instagram", "facebook"]);
const processedInMemory = new Set();
const handoffInMemory = new Map();
const MAX_PROCESSING_ATTEMPTS = 5;
let warnedMissingMessagesTable = false;
let warnedMissingHandoffTable = false;

const UNSUPPORTED_MESSAGE_REPLY =
  "Por ahora puedo ayudarte mediante mensajes de texto. Escríbeme tu consulta, por favor.";

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function cleanText(value) {
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

function fallbackMessageId({ channel, externalUserId, timestamp, text, messageType }) {
  const source = [channel, externalUserId, timestamp, messageType, text].join(":");
  return "derived." + crypto.createHash("sha256").update(source).digest("hex");
}

function normalizeMetaTimestamp(value, channel) {
  const raw = cleanText(value);
  if (!raw) return null;

  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) return null;

  const milliseconds = channel === "whatsapp" ? numeric * 1000 : numeric;
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizedMessage({
  channel,
  externalUserId,
  messageId,
  text,
  messageType = "text",
  timestamp = "",
  customerName = "",
}) {
  const normalized = {
    channel,
    externalUserId: String(externalUserId),
    messageId: cleanText(messageId),
    text: cleanText(text),
    messageType: cleanText(messageType) || "unknown",
    timestamp: cleanText(timestamp),
  };

  const name = cleanText(customerName);
  if (name) normalized.customerName = name;

  if (!normalized.messageId) {
    normalized.messageId = fallbackMessageId(normalized);
  }

  return normalized;
}

function parseWhatsApp(body, onIgnored) {
  const messages = [];

  for (const entry of asArray(body.entry)) {
    for (const change of asArray(asObject(entry)?.changes)) {
      const value = asObject(asObject(change)?.value);
      const wabaId = cleanText(asObject(entry)?.id);
      const phoneNumberId = cleanText(asObject(value?.metadata)?.phone_number_id);
      const contactNames = new Map();

      for (const rawContact of asArray(value?.contacts)) {
        const contact = asObject(rawContact);
        const waId = cleanText(contact?.wa_id);
        const businessUserId = cleanText(contact?.user_id);
        const name = cleanText(asObject(contact?.profile)?.name);
        if (waId && name) contactNames.set(waId, name);
        if (businessUserId && name) contactNames.set(businessUserId, name);
      }

      for (const item of asArray(value?.messages)) {
        const message = asObject(item);
        // Meta may omit the phone-based from value when a user hides their
        // number behind a WhatsApp username. from_user_id (BSUID) is then
        // the routable sender identity.
        const phoneBasedUserId = cleanText(message?.from);
        const businessUserId = cleanText(message?.from_user_id);
        const externalUserId = phoneBasedUserId || businessUserId;
        if (!message || !externalUserId) {
          onIgnored?.({
            messageId: cleanText(message?.id), externalUserId,
            reason: "missing_sender", wabaId, phoneNumberId,
          });
          continue;
        }

        const messageType = cleanText(message.type) || "unknown";
        const text =
          messageType === "text" ? cleanText(asObject(message.text)?.body) : "";

        if (messageType === "text" && !text) {
          onIgnored?.({
            messageId: cleanText(message.id), externalUserId,
            reason: "empty_text", wabaId, phoneNumberId,
          });
          continue;
        }

        messages.push({
          ...normalizedMessage({
            channel: "whatsapp",
            externalUserId,
            messageId: message.id,
            text,
            messageType,
            timestamp: message.timestamp,
            customerName: contactNames.get(externalUserId) || "",
          }),
          ...(wabaId ? { wabaId } : {}),
          ...(phoneNumberId ? { phoneNumberId } : {}),
        });
      }
    }
  }

  return messages;
}

function messengerMessageType(message) {
  if (typeof message?.text === "string") return "text";
  if (asArray(message?.attachments).length > 0) {
    return cleanText(asObject(message.attachments[0])?.type) || "attachment";
  }
  return "unknown";
}

function parseMessenger(body, channel, ownAccountId) {
  const messages = [];

  for (const entry of asArray(body.entry)) {
    for (const item of asArray(asObject(entry)?.messaging)) {
      const event = asObject(item);
      const message = asObject(event?.message);
      const externalUserId = cleanText(asObject(event?.sender)?.id);

      if (
        !message ||
        !externalUserId ||
        message.is_echo === true ||
        (ownAccountId && externalUserId === ownAccountId)
      ) {
        continue;
      }

      const messageType = messengerMessageType(message);
      const text = cleanText(message.text);
      if (messageType === "text" && !text) continue;

      const entryId = cleanText(asObject(entry)?.id);
      const recipientId = cleanText(asObject(event?.recipient)?.id);
      // Do not trust inconsistent business identities for attachment delivery.
      const businessAccountId = entryId && recipientId && entryId !== recipientId
        ? "" : recipientId || entryId;
      messages.push({
        ...normalizedMessage({
          channel,
          externalUserId,
          messageId: message.mid,
          text,
          messageType,
          timestamp: event.timestamp,
        }),
        ...(businessAccountId ? {businessAccountId} : {}),
      });
    }
  }

  return messages;
}

export function parseMetaWebhook(body = {}, options = {}) {
  const payload = asObject(body);
  if (!payload) return [];

  if (payload.object === "whatsapp_business_account") {
    return parseWhatsApp(payload, options.onIgnored);
  }
  if (payload.object === "instagram") {
    return parseMessenger(
      payload,
      "instagram",
      cleanText(options.instagramAccountId ?? env.meta.instagramAccountId)
    );
  }
  if (payload.object === "page") {
    return parseMessenger(
      payload,
      "facebook",
      cleanText(options.facebookPageId ?? env.meta.facebookPageId)
    );
  }
  return [];
}

export function parseMetaStatusUpdates(body = {}) {
  const payload = asObject(body);
  if (!payload || payload.object !== "whatsapp_business_account") return [];

  const updates = [];
  for (const entry of asArray(payload.entry)) {
    for (const change of asArray(asObject(entry)?.changes)) {
      const value = asObject(asObject(change)?.value);
      for (const rawStatus of asArray(value?.statuses)) {
        const status = asObject(rawStatus);
        const messageId = cleanText(status?.id);
        const state = cleanText(status?.status).toLowerCase();
        if (!messageId || !["sent", "delivered", "read", "failed"].includes(state)) {
          continue;
        }

        const firstError = asObject(asArray(status?.errors)[0]);
        const errorDetail = cleanText(
          firstError?.message || firstError?.title || firstError?.error_data?.details
        );
        const parsedErrorCode = Number(firstError?.code);
        const errorCode = Number.isInteger(parsedErrorCode) && parsedErrorCode > 0
          ? parsedErrorCode
          : null;
        const errorType = cleanText(firstError?.type);
        const errorTitle = cleanText(firstError?.title).slice(0, 120);

        updates.push({
          channel: "whatsapp",
          messageId,
          status: state,
          timestamp: cleanText(status?.timestamp),
          errorDetail: errorDetail.slice(0, 1000),
          errorCode,
          errorType,
          errorTitle,
        });
      }
    }
  }
  return updates;
}

export function verifyMetaSignature(signatureHeader, rawBody) {
  if (!env.meta.appSecret) return env.nodeEnv !== "production";
  if (!signatureHeader || !Buffer.isBuffer(rawBody)) return false;

  const signature = String(signatureHeader);
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;

  const expected =
    "sha256=" +
    crypto.createHmac("sha256", env.meta.appSecret).update(rawBody).digest("hex");
  const actualBuffer = Buffer.from(signature, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");

  return (
    actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

export function isHumanHandoffRequest(text) {
  return contactIntent(text).authorized;
}

export async function getHumanAssistanceContext(channel, externalUserId, db = pool) {
  validateConversation(channel, externalUserId);
  // El outbox ya es durable. No se necesita un contador en memoria ni modificar
  // la reserva para recordar que la única invitación ya se presentó en este chat.
  const result = await db.query(
    `SELECT EXISTS (
       SELECT 1 FROM meta_messages
       WHERE channel = $1 AND external_user_id = $2
         AND direction = 'outgoing' AND author = 'assistant' AND content = $3
     ) AS offered,
     COALESCE((
       SELECT content = $3 FROM meta_messages
       WHERE channel = $1 AND external_user_id = $2
         AND direction = 'outgoing' AND author = 'assistant'
       ORDER BY created_at DESC, id DESC LIMIT 1
     ), FALSE) AS awaiting_confirmation;`,
    [channel, externalUserId, HUMAN_ASSISTANCE_OFFER]
  );
  return {
    offered: result.rows[0]?.offered === true,
    awaitingConfirmation: result.rows[0]?.awaiting_confirmation === true,
  };
}

function conversationKey(channel, externalUserId) {
  return channel + ":" + externalUserId;
}

function validateConversation(channel, externalUserId) {
  if (!META_CHANNELS.has(channel)) {
    const error = new Error("Canal de Meta no válido.");
    error.statusCode = 400;
    throw error;
  }

  if (!externalUserId || String(externalUserId).length > 160) {
    const error = new Error("external_user_id no es válido.");
    error.statusCode = 400;
    throw error;
  }
}

export async function persistIncomingMessages(messages, db = pool) {
  if (messages.length === 0) return [];

  const client = typeof db.connect === "function" ? await db.connect() : db;
  const shouldRelease = client !== db;

  try {
    if (shouldRelease) await client.query("BEGIN");
    const stored = [];

    for (const message of messages) {
      validateConversation(message.channel, message.externalUserId);
      const metaTimestamp = normalizeMetaTimestamp(message.timestamp, message.channel);

      await client.query(
        `INSERT INTO meta_conversations
          (channel, external_user_id, customer_name, last_message_at, updated_at)
         VALUES ($1, $2, NULLIF($3, ''), COALESCE($4::timestamptz, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP)
         ON CONFLICT (channel, external_user_id) DO UPDATE SET
           customer_name = COALESCE(NULLIF(EXCLUDED.customer_name, ''), meta_conversations.customer_name),
           last_message_at = GREATEST(
             COALESCE(meta_conversations.last_message_at, '-infinity'::timestamptz),
             COALESCE(EXCLUDED.last_message_at, CURRENT_TIMESTAMP)
           ),
           updated_at = CURRENT_TIMESTAMP;`,
        [
          message.channel,
          message.externalUserId,
          cleanText(message.customerName),
          metaTimestamp,
        ]
      );

      const insertedMessage = await client.query(
        `INSERT INTO meta_messages
          (channel, external_user_id, meta_message_id, direction, author, message_type, content, status, meta_timestamp)
         VALUES ($1, $2, $3, 'incoming', 'client', $4, $5, 'pending', $6)
         ON CONFLICT (channel, meta_message_id) WHERE meta_message_id IS NOT NULL DO NOTHING
         RETURNING id;`,
        [
          message.channel,
          message.externalUserId,
          message.messageId,
          message.messageType,
          message.text,
          metaTimestamp,
        ]
      );
      if (insertedMessage.rows.length > 0) {
        await client.query(
          `UPDATE meta_conversations SET resolved_at = NULL
           WHERE channel = $1 AND external_user_id = $2 AND resolved_at IS NOT NULL;`,
          [message.channel, message.externalUserId]
        );
      }

      const result = await client.query(
        `SELECT id, channel, external_user_id, meta_message_id, message_type, content,
                status, meta_timestamp, processing_attempts, created_at
         FROM meta_messages
         WHERE channel = $1 AND meta_message_id = $2
         LIMIT 1;`,
        [message.channel, message.messageId]
      );
      if (result.rows[0]) stored.push(result.rows[0]);
    }

    if (shouldRelease) await client.query("COMMIT");
    return stored;
  } catch (error) {
    if (shouldRelease) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (shouldRelease) client.release();
  }
}

async function claimMessage(message, db = pool) {
  const key = conversationKey(message.channel, message.messageId);

  try {
    await persistIncomingMessages([message], db);
    const result = await db.query(
      `UPDATE meta_messages
       SET status = 'processing',
           processing_attempts = processing_attempts + 1,
           last_attempt_at = CURRENT_TIMESTAMP,
           error_detail = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE channel = $1
         AND meta_message_id = $2
         AND direction = 'incoming'
         AND status IN ('pending', 'failed')
         AND processing_attempts < $3
       RETURNING id, processing_attempts;`,
      [message.channel, message.messageId, MAX_PROCESSING_ATTEMPTS]
    );
    return result.rows[0] || false;
  } catch (error) {
    if (env.nodeEnv === "production") throw error;

    if (!warnedMissingMessagesTable) {
      console.warn(
        "No se pudo usar meta_messages; se usará memoria temporal en desarrollo:",
        error.message
      );
      warnedMissingMessagesTable = true;
    }

    if (processedInMemory.has(key)) return false;
    processedInMemory.add(key);
    if (processedInMemory.size > 10_000) processedInMemory.clear();
    return true;
  }
}

async function releaseMessageClaim(message, error = null, db = pool) {
  const key = conversationKey(message.channel, message.messageId);
  processedInMemory.delete(key);

  try {
    await db.query(
      `UPDATE meta_messages
       SET status = 'failed',
           error_detail = $3,
           -- En un recovery no se conserva el phone_number_id en esta tabla.
           -- No repetir rechazos definitivos de autorización o emisor.
           processing_attempts = CASE WHEN $4 THEN $5 ELSE processing_attempts END,
           updated_at = CURRENT_TIMESTAMP
       WHERE channel = $1 AND meta_message_id = $2 AND direction = 'incoming';`,
      [
        message.channel,
        message.messageId,
        cleanText(error?.message || error).slice(0, 1000) || null,
        error?.code === "WA_PHONE_NUMBER_MISMATCH" || error?.nonRetryable === true,
        MAX_PROCESSING_ATTEMPTS,
      ]
    );
  } catch {
    // En desarrollo la tabla puede no existir antes de ejecutar la migración.
  }
}

async function completeMessage(message, db = pool) {
  const key = conversationKey(message.channel, message.messageId);
  processedInMemory.add(key);

  try {
    await db.query(
      `UPDATE meta_messages
       SET status = 'received', error_detail = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE channel = $1 AND meta_message_id = $2 AND direction = 'incoming';`,
      [message.channel, message.messageId]
    );
  } catch (error) {
    if (env.nodeEnv === "production") throw error;
  }
}

async function getHandoffState(channel, externalUserId, db = pool) {
  const key = conversationKey(channel, externalUserId);

  try {
    const result = await db.query(
      "SELECT handoff_active FROM meta_conversations WHERE channel = $1 AND external_user_id = $2 LIMIT 1;",
      [channel, externalUserId]
    );
    return result.rows[0]?.handoff_active !== false;
  } catch (error) {
    if (env.nodeEnv === "production") throw error;

    if (!warnedMissingHandoffTable) {
      console.warn(
        "No se pudo usar meta_conversations; el handoff será temporal en desarrollo:",
        error.message
      );
      warnedMissingHandoffTable = true;
    }
    return handoffInMemory.get(key) === true;
  }
}

export async function setHandoffState(
  channel,
  externalUserId,
  active,
  db = pool
) {
  validateConversation(channel, externalUserId);
  const key = conversationKey(channel, externalUserId);
  handoffInMemory.set(key, active === true);

  try {
    const result = await db.query(
      `INSERT INTO meta_conversations
        (channel, external_user_id, handoff_active, handoff_requested_at, handoff_resolved_at, updated_at)
       VALUES ($1, $2, $3,
         CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END,
         CASE WHEN $3 THEN NULL ELSE CURRENT_TIMESTAMP END,
         CURRENT_TIMESTAMP)
       ON CONFLICT (channel, external_user_id) DO UPDATE SET
         handoff_active = EXCLUDED.handoff_active,
         handoff_requested_at = CASE
           WHEN EXCLUDED.handoff_active THEN CURRENT_TIMESTAMP
           ELSE meta_conversations.handoff_requested_at
         END,
         handoff_resolved_at = CASE
           WHEN EXCLUDED.handoff_active THEN NULL
           ELSE CURRENT_TIMESTAMP
         END,
         updated_at = CURRENT_TIMESTAMP
       RETURNING channel, external_user_id, customer_name, handoff_active,
                 handoff_requested_at, handoff_resolved_at, updated_at;`,
      [channel, externalUserId, active === true]
    );
    // Al terminar una atención humana sin aprobación comercial, conservar el
    // borrador pero desbloquear el flujo de la IA. No tocar reservas ya aprobadas.
    if (active !== true) {
      await db.query(
        `UPDATE public.ai_conversations
         SET booking_context = jsonb_set(
           booking_context,
           '{whatsapp_mvp}',
           ((booking_context -> 'whatsapp_mvp') - 'awaiting'::text) || '{"state":"browsing"}'::jsonb,
           false
         ),
         updated_at = CURRENT_TIMESTAMP
         WHERE channel = $1 AND external_user_id = $2
           AND booking_context->'whatsapp_mvp'->>'state' = 'handoff'
           AND NOT (booking_context->'whatsapp_mvp' ? 'staff_confirmation');`,
        [channel, externalUserId]
      );
    }
    return result.rows[0];
  } catch (error) {
    if (env.nodeEnv === "production") throw error;
    return {
      channel,
      external_user_id: externalUserId,
      handoff_active: active === true,
    };
  }
}

export async function listActiveHandoffs(db = pool) {
  const result = await db.query(
    `SELECT c.channel, c.external_user_id, c.customer_name, c.handoff_requested_at, c.updated_at,
            a.booking_context -> 'whatsapp_mvp' AS reservation_context
     FROM meta_conversations c
     LEFT JOIN ai_conversations a
       ON a.channel = c.channel AND a.external_user_id = c.external_user_id
     WHERE c.handoff_active = TRUE OR (
       a.booking_context->'whatsapp_mvp'->>'state' = 'handoff'
       AND a.booking_context->'whatsapp_mvp'->'guest_reservation_consent'->>'confirmed' = 'true'
       AND NOT (a.booking_context->'whatsapp_mvp' ? 'staff_confirmation')
     )
     ORDER BY c.handoff_requested_at ASC NULLS LAST, c.updated_at ASC;`
  );
  return result.rows;
}


export async function getConversationDashboard(db = pool) {
  // Conteos sin paginación: las tarjetas nunca dependen de los 50 chats visibles.
  const result = await db.query(
    `SELECT c.channel,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE NOT c.handoff_active AND c.resolved_at IS NULL)::int AS ai,
            COUNT(*) FILTER (WHERE c.handoff_active AND c.resolved_at IS NULL)::int AS manual,
            COUNT(*) FILTER (WHERE c.resolved_at IS NOT NULL)::int AS resolved,
            COUNT(*) FILTER (
              WHERE c.resolved_at IS NULL
                AND m.direction = 'incoming' AND m.status IN ('received', 'failed')
            )::int AS unanswered,
            COUNT(*) FILTER (WHERE c.resolved_at IS NULL AND m.direction='incoming'
              AND m.status IN ('received','failed')
              AND COALESCE(m.meta_timestamp,m.created_at) < NOW() - INTERVAL '2 hours')::int AS overdue,
            COUNT(*) FILTER (WHERE c.resolved_at IS NULL AND m.direction='outgoing'
              AND m.status='failed')::int AS failed
     FROM meta_conversations c
     LEFT JOIN LATERAL (
       SELECT direction, status, meta_timestamp, created_at
       FROM meta_messages
       WHERE channel = c.channel AND external_user_id = c.external_user_id
       ORDER BY COALESCE(meta_timestamp, created_at) DESC, id DESC
       LIMIT 1
     ) m ON TRUE
     GROUP BY c.channel;`
  );
  const channels = Object.fromEntries(
    ["instagram", "facebook", "whatsapp"].map((channel) => [
      channel, { total: 0, ai: 0, manual: 0, resolved: 0, unanswered: 0, overdue: 0, failed: 0 },
    ])
  );
  for (const row of result.rows) {
    if (!channels[row.channel]) continue;
    channels[row.channel] = Object.fromEntries(
      ["total", "ai", "manual", "resolved", "unanswered", "overdue", "failed"].map((key) => [key, Number(row[key]) || 0])
    );
  }
  const sum = (field) => Object.values(channels).reduce((value, channel) => value + channel[field], 0);
  return { total: sum("total"), ai: sum("ai"), manual: sum("manual"),
    resolved: sum("resolved"), unanswered: sum("unanswered"), overdue: sum("overdue"), failed: sum("failed"), channels };
}

export async function listConversations(db = pool, options = {}) {
  const allowedChannels = new Set(["instagram", "facebook", "whatsapp"]);
  const allowedStatuses = new Set(["all", "ai", "manual", "resolved", "unanswered", "overdue", "failed", "notice_review"]);
  const channel = allowedChannels.has(options.channel) ? options.channel : null;
  const status = allowedStatuses.has(options.status) ? options.status : "all";
  const search = String(options.search || "").trim().slice(0, 100);
  const limit = Math.min(Math.max(Number(options.limit) || 50, 1), 100);
  const offset = Math.min(Math.max(Number(options.offset) || 0, 0), 100000);
  const result = await db.query(
    `SELECT c.channel, c.external_user_id, c.customer_name, c.handoff_active,
            c.handoff_requested_at, c.handoff_resolved_at, c.resolved_at,
            c.created_at, c.updated_at,
            a.booking_context -> 'whatsapp_mvp' AS reservation_context,
            m.content AS last_message, m.author AS last_author,
            m.direction AS last_direction, m.message_type AS last_message_type,
            m.status AS last_status,
            notice.notify_status AS assistance_status, notice.created_at AS assistance_at,
            COALESCE(m.meta_timestamp, m.created_at, c.last_message_at, c.updated_at) AS last_message_at
     FROM meta_conversations c
     LEFT JOIN ai_conversations a
       ON a.channel = c.channel AND a.external_user_id = c.external_user_id
     LEFT JOIN LATERAL (
       SELECT content, author, direction, message_type, status, meta_timestamp, created_at
       FROM meta_messages
       WHERE channel = c.channel AND external_user_id = c.external_user_id
       ORDER BY COALESCE(meta_timestamp, created_at) DESC, id DESC
       LIMIT 1
     ) m ON TRUE
     LEFT JOIN LATERAL (
       SELECT q.notify_status,q.created_at
       FROM public.human_assistance_emails q
       JOIN public.meta_messages src ON src.id=q.id
       WHERE src.channel=c.channel AND src.external_user_id=c.external_user_id
       ORDER BY q.created_at DESC,q.id DESC LIMIT 1
     ) notice ON TRUE
     WHERE ($1::text IS NULL OR c.channel = $1)
       AND ($2 = '' OR COALESCE(c.customer_name, '') ILIKE '%' || $2 || '%'
         OR c.external_user_id ILIKE '%' || $2 || '%'
         OR COALESCE(m.content, '') ILIKE '%' || $2 || '%')
       AND (
         $3 = 'all'
         OR ($3 = 'ai' AND NOT c.handoff_active AND c.resolved_at IS NULL)
         OR ($3 = 'manual' AND c.handoff_active AND c.resolved_at IS NULL)
         OR ($3 = 'resolved' AND c.resolved_at IS NOT NULL)
         OR ($3 = 'notice_review' AND c.resolved_at IS NULL
             AND notice.notify_status IN ('review','failed','uncertain'))
         OR ($3 = 'failed' AND c.resolved_at IS NULL AND m.direction='outgoing' AND m.status='failed')
         OR ($3 = 'overdue' AND c.resolved_at IS NULL AND m.direction='incoming'
           AND m.status IN ('received','failed')
           AND COALESCE(m.meta_timestamp,m.created_at) < NOW() - INTERVAL '2 hours')
         OR ($3 = 'unanswered' AND c.resolved_at IS NULL
           AND m.direction = 'incoming' AND m.status IN ('received', 'failed'))
       )
     ORDER BY COALESCE(m.meta_timestamp, m.created_at, c.last_message_at, c.updated_at) DESC
     LIMIT $4 OFFSET $5;`,
    [channel, search, status, limit, offset]
  );
  return result.rows;
}

export async function setConversationResolved(channel, externalUserId, resolved, db = pool) {
  validateConversation(channel, externalUserId);
  const result = await db.query(
    `UPDATE meta_conversations
     SET resolved_at = CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END,
         updated_at = CURRENT_TIMESTAMP
     WHERE channel = $1 AND external_user_id = $2
     RETURNING channel, external_user_id, resolved_at, handoff_active, updated_at;`,
    [channel, externalUserId, resolved === true]
  );
  return result.rows[0] || null;
}

export async function listConversationMessages(
  channel,
  externalUserId,
  { limit = 50 } = {},
  db = pool
) {
  validateConversation(channel, externalUserId);
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const result = await db.query(
    `SELECT * FROM (
       SELECT id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
              direction, author, message_type, content, status, meta_timestamp,
              error_detail, processing_attempts, created_at, updated_at
       FROM meta_messages
       WHERE channel = $1 AND external_user_id = $2
       ORDER BY COALESCE(meta_timestamp, created_at) DESC, id DESC
       LIMIT $3
     ) recent
     ORDER BY COALESCE(meta_timestamp, created_at) ASC, id ASC;`,
    [channel, externalUserId, safeLimit]
  );
  return result.rows;
}

export async function isFirstMetaIncomingMessage(channel, externalUserId, incomingId, db = pool, messageText = "") {
  if (!incomingId || !["instagram", "facebook", "whatsapp"].includes(channel)) return false;
  // El primer mensaje recibe la bienvenida incluso si otros mensajes
  // llegaron en el mismo webhook.
  const result = await db.query(
    "SELECT id, direction FROM meta_messages WHERE channel = $1 AND external_user_id = $2 ORDER BY id ASC LIMIT 1;",
    [channel, externalUserId]
  );
  const firstEverMessage = result.rows.length === 1 &&
    Number(result.rows[0].id) === Number(incomingId) &&
    result.rows[0].direction === "incoming";
  if (firstEverMessage) return true;

  // Los huéspedes antiguos conservan el historial. Si vuelven a escribir
  // un saludo breve y nunca recibieron la bienvenida global, la presentamos
  // una sola vez sin obligarlos a iniciar un chat distinto.
  // Una conversación existente solo se saluda cuando empieza de forma clara:
  // no se interrumpe una reserva en curso con otra presentación.
  const startsConversation = isOpeningGreetingOnly(messageText) ||
    /\b(?:hola|buenas|buenos dias)\b/i.test(
        String(messageText || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      );
  if (!startsConversation) return false;
  const previousWelcome = await db.query(
    `SELECT EXISTS (
       SELECT 1 FROM meta_messages
       WHERE channel = $1 AND external_user_id = $2
         AND direction = 'outgoing' AND author = 'assistant'
         AND (content LIKE '%Estas son nuestras categorías y tarifas vigentes:%'
           OR content LIKE '%Bienvenido a Casa Huéspedes.%'
           OR content LIKE '%Bienvenido(a) a Casa Huéspedes Pimentel.%'
           OR content LIKE '%Welcome to Casa Huéspedes Pimentel.%'
           OR content LIKE '%Bem-vindo(a) à Casa Huéspedes Pimentel.%'
           OR content LIKE '%Bienvenue à Casa Huéspedes Pimentel.%')
     ) AS has_welcome;`,
    [channel, externalUserId]
  );
  return previousWelcome.rows[0]?.has_welcome === false;
}

async function getRecentConversationHistory(
  channel,
  externalUserId,
  excludeMessageId,
  db = pool
) {
  const result = await db.query(
    `WITH last_ai AS (
       SELECT MAX(created_at) AS created_at
       FROM meta_messages
       WHERE channel = $1
         AND external_user_id = $2
         AND author = 'assistant'
         AND status IN ('sent', 'delivered', 'read')
     )
     SELECT author, content, meta_messages.created_at
     FROM meta_messages, last_ai
     WHERE channel = $1
       AND external_user_id = $2
       AND content <> ''
       AND author <> 'system'
       AND ($3::text IS NULL OR meta_message_id IS DISTINCT FROM $3)
       AND (direction = 'incoming' OR status IN ('sent', 'delivered', 'read'))
       AND (last_ai.created_at IS NULL OR meta_messages.created_at > last_ai.created_at)
     ORDER BY meta_messages.created_at DESC, id DESC
     LIMIT 20;`,
    [channel, externalUserId, excludeMessageId || null]
  );

  const history = result.rows.reverse();
  return history.some((item) => item.author === "admin") ? history : [];
}

async function findAssistantOutgoingForIncoming(incomingId, db = pool, author = "assistant") {
  if (!incomingId) return null;
  const result = await db.query(
    `SELECT id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
            direction, author, message_type, content, status, error_detail,
            processing_attempts, delivery_part_count, delivery_next_part_index,
            delivery_part_message_ids, created_at, updated_at
     FROM meta_messages
     WHERE in_reply_to_message_id = $1
       AND direction = 'outgoing'
       AND author = $2
     ORDER BY id ASC
     LIMIT 1;`,
    [incomingId, author]
  );
  return result.rows[0] || null;
}

async function createOutgoingMessage(
  message,
  reply,
  author,
  inReplyToMessageId = null,
  db = pool
) {
  if(author !== "admin" && reply !== SERVICES_IMAGE_URL)reply=withAssistantEmoji(reply);
  await db.query(
    `INSERT INTO meta_conversations
      (channel, external_user_id, last_message_at, updated_at)
     VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT (channel, external_user_id) DO UPDATE SET
       last_message_at = CURRENT_TIMESTAMP,
       updated_at = CURRENT_TIMESTAMP;`,
    [message.channel, message.externalUserId]
  );

  try {
    const saved = await db.query(
      `INSERT INTO meta_messages
        (channel, external_user_id, direction, author, message_type, content,
         status, meta_timestamp, in_reply_to_message_id)
       VALUES ($1, $2, 'outgoing', $3, $6, $4, 'pending', CURRENT_TIMESTAMP, $5)
       RETURNING id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
                 direction, author, message_type, content, status, error_detail,
                 processing_attempts, delivery_part_count, delivery_next_part_index,
                 delivery_part_message_ids, delivery_parts, meta_timestamp, created_at, updated_at;`,
      [message.channel, message.externalUserId, author, reply, inReplyToMessageId, reply === SERVICES_IMAGE_URL ? 'image' : 'text']
    );
    return saved.rows[0];
  } catch (error) {
    if (error?.code === "23505" && inReplyToMessageId && ["assistant", "system"].includes(author)) {
      return findAssistantOutgoingForIncoming(inReplyToMessageId, db, author);
    }
    throw error;
  }
}

export async function listRecoverableMessages(db = pool) {
  await db.query(
    `UPDATE meta_messages AS incoming
     SET status = 'failed',
         error_detail = COALESCE(
           incoming.error_detail,
           'Entrega de Instagram interrumpida antes de completarse.'
         ),
         updated_at = CURRENT_TIMESTAMP
     WHERE incoming.channel = 'instagram'
       AND incoming.direction = 'incoming'
       AND incoming.status = 'processing'
       AND EXISTS (
         SELECT 1
         FROM meta_messages AS outgoing
         WHERE outgoing.in_reply_to_message_id = incoming.id
           AND outgoing.channel = 'instagram'
           AND outgoing.direction = 'outgoing'
           AND outgoing.author = 'assistant'
           AND outgoing.status IN ('pending', 'failed')
       );`
  );

  await db.query(
    `UPDATE meta_messages
     SET status = 'failed',
         error_detail = COALESCE(error_detail, 'Procesamiento interrumpido antes de completarse.'),
         updated_at = CURRENT_TIMESTAMP
     WHERE direction = 'incoming'
       AND status = 'processing'
       AND last_attempt_at < CURRENT_TIMESTAMP - INTERVAL '5 minutes';`
  );

  const pending = await db.query(
    `SELECT channel, external_user_id, meta_message_id, content, message_type, meta_timestamp
     FROM meta_messages
     WHERE direction = 'incoming'
       AND status IN ('pending', 'failed')
       AND processing_attempts < $1
     ORDER BY created_at ASC
     LIMIT 100;`,
    [MAX_PROCESSING_ATTEMPTS]
  );

  return pending.rows.map((row) => {
    let timestamp = "";
    if (row.meta_timestamp) {
      const milliseconds = new Date(row.meta_timestamp).getTime();
      timestamp =
        row.channel === "whatsapp"
          ? String(Math.floor(milliseconds / 1000))
          : String(milliseconds);
    }
    return normalizedMessage({
      channel: row.channel,
      externalUserId: row.external_user_id,
      messageId: row.meta_message_id,
      text: row.content,
      messageType: row.message_type,
      timestamp,
    });
  });
}

export async function applyMetaStatusUpdates(updates, db = pool) {
  const changed = [];
  for (const update of updates) {
    if (update.channel !== "whatsapp") continue;

    const result = await db.query(
      `UPDATE meta_messages
       SET status = CASE
         WHEN $2 = 'read' AND status IN ('pending', 'processing', 'failed', 'sent', 'delivered', 'read') THEN 'read'
         WHEN $2 = 'delivered' AND status IN ('pending', 'processing', 'failed', 'sent', 'delivered') THEN 'delivered'
         WHEN $2 = 'sent' AND status IN ('pending', 'processing', 'failed', 'sent') THEN 'sent'
         -- No dejar que un fallo tardío revierta una entrega confirmada.
         WHEN $2 = 'failed' AND status NOT IN ('delivered', 'read') THEN 'failed'
         ELSE status
       END,
       error_detail = CASE
         WHEN $2 = 'failed' AND status NOT IN ('delivered', 'read') THEN NULLIF($3, '')
         WHEN $2 IN ('sent', 'delivered', 'read') THEN NULL
         ELSE error_detail
       END,
       updated_at = CURRENT_TIMESTAMP
       WHERE channel = 'whatsapp'
         AND meta_message_id = $1
         AND direction = 'outgoing'
       RETURNING id, meta_message_id, status;`,
      [update.messageId, update.status, cleanText(update.errorDetail).slice(0, 1000)]
    );
    if (result.rows[0]) changed.push(result.rows[0]);
  }
  return changed;
}

function graphBaseUrl() {
  const version = cleanText(env.meta.graphApiVersion);
  if (!/^v\d+\.\d+$/.test(version)) {
    const error = new Error("META_GRAPH_API_VERSION no es válida.");
    error.statusCode = 503;
    throw error;
  }
  return "https://graph.facebook.com/" + version;
}

async function graphPost(path, accessToken, payload) {
  if (!accessToken) {
    throw new Error("Falta el token del canal de Meta.");
  }

  const response = await fetch(graphBaseUrl() + "/" + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });

  const responseText = await response.text();
  if (!response.ok) {
    let graphErrorCode = null;
    let authorizationDenied = false;
    try {
      const parsed = JSON.parse(responseText);
      const code = Number(parsed?.error?.code);
      authorizationDenied = code === 100 && /^Authorization Error\b/i.test(parsed?.error?.message || "");
      if (Number.isInteger(code) && code > 0) graphErrorCode = code;
    } catch {
      // Meta puede devolver un cuerpo que no sea JSON.
    }

    const error = new Error(
      "Meta respondió " + response.status + ": " + responseText.slice(0, 300)
    );
    // Repetir el mismo token inválido o un mensaje fuera de la ventana
    // de servicio no resuelve la causa y puede generar peticiones duplicadas.
    error.nonRetryable = authorizationDenied || [401, 403].includes(response.status) ||
      [190, 131047].includes(graphErrorCode);
    if (graphErrorCode !== null) error.graphErrorCode = graphErrorCode;
    throw error;
  }

  try {
    return responseText ? JSON.parse(responseText) : {};
  } catch {
    return {};
  }
}

function whatsappRecipientAddress(externalUserId) {
  const recipientId = cleanText(externalUserId);
  if (!recipientId) throw new Error("Falta el identificador del destinatario de WhatsApp.");

  // Phone-based WhatsApp IDs continue using to. BSUIDs use recipient.
  return /^\+?\d+$/.test(recipientId)
    ? { to: recipientId }
    : { recipient: recipientId };
}

async function sendWhatsApp(externalUserId, reply, inboundPhoneNumberId = "") {
  if (!env.meta.whatsappPhoneNumberId) {
    throw new Error("Falta WHATSAPP_PHONE_NUMBER_ID.");
  }

  // La ventana de servicio pertenece al número que recibe el webhook.
  // Con otro emisor Meta puede aceptar el envío y marcarlo luego 131047.
  const origin = cleanText(inboundPhoneNumberId);
  const sender = cleanText(env.meta.whatsappPhoneNumberId);
  if (origin && origin !== sender) {
    const error = new Error(
      "El número WhatsApp de entrada no coincide con el emisor configurado."
    );
    error.code = "WA_PHONE_NUMBER_MISMATCH";
    error.nonRetryable = true;
    throw error;
  }

  return graphPost(
    env.meta.whatsappPhoneNumberId + "/messages",
    env.meta.whatsappAccessToken,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...whatsappRecipientAddress(externalUserId),
      ...(reply === SERVICES_IMAGE_URL
        ? {type:"image",image:{link:SERVICES_IMAGE_URL,caption:"Nuestra terraza 📷"}}
        : {type:"text",text:{preview_url:false,body:reply}}),
    }
  );
}

function brochureInboundEligible(message) {
  if (message.channel === "whatsapp") return validBrochureInbound(message, env.meta.whatsappPhoneNumberId);
  const accountId = message.channel === "instagram" ? env.meta.instagramAccountId : env.meta.facebookPageId;
  return validSocialBrochureInbound(message, accountId);
}

// Only use the configured sender and a fresh incoming event.
async function deliverBrochureFollowUp(message, primaryOutgoing, dependencies, eligible) {
  const config = brochureConfig(process.env, message.channel);
  const explicit = explicitBrochureRequest(message.text);
  if (!config || !dependencies.db || !primaryOutgoing?.id || !explicit ||
      !brochureInboundEligible(message)) return;
  let outgoing;
  try {
    if (await dependencies.getHandoff(message.channel,message.externalUserId)) return;
    outgoing = await claimBrochure({db: dependencies.db, message, primaryId: primaryOutgoing.id, config, explicit, greeting: isOpeningGreetingOnly(message.text)});
    if (!outgoing) return;
    if (await dependencies.getHandoff(message.channel,message.externalUserId)) {
      await dependencies.recordOutgoing(message,config.url,"system",null,new Error("Atención humana activa; revista no enviada"),dependencies.db,outgoing);
      return;
    }
    let result;
    if (message.channel === "whatsapp") {
      result = await graphPost(env.meta.whatsappPhoneNumberId + "/messages",env.meta.whatsappAccessToken,
        brochureDocumentPayload(whatsappRecipientAddress(message.externalUserId),config));
    } else {
      const payload = socialBrochurePayload(message.channel,message.externalUserId,config);
      result = message.channel === "instagram"
        ? await sendInstagramNativeMessage(message.externalUserId,payload.message)
        : await graphPost(env.meta.facebookPageId + "/messages",env.meta.facebookPageAccessToken,payload);
    }
    if (!sentMessageId(result)) throw new Error("Meta no devolvió ID de aceptación del documento.");
    await dependencies.recordOutgoing(message,config.url,"system",result,null,dependencies.db,outgoing);
  } catch (error) {
    // Do not fail or replay the primary text reply if the document fails.
    if (outgoing) {
      try { await dependencies.recordOutgoing(message,config.url,"system",null,new Error("No se confirmó aceptación de la revista; verificar estado antes de reenviar."),dependencies.db,outgoing); } catch {}
    }
    console.warn(JSON.stringify({component:"meta_webhook",event:"brochure_delivery_unconfirmed",channel:message.channel,code:cleanText(error?.graphErrorCode || error?.code)||"unknown"}));
  }
}

async function sendFacebook(externalUserId, reply) {
  if (!env.meta.facebookPageId) throw new Error("Falta FACEBOOK_PAGE_ID.");
  return graphPost(
    env.meta.facebookPageId + "/messages",
    env.meta.facebookPageAccessToken,
    {
      messaging_type: "RESPONSE",
      recipient: { id: externalUserId },
      message: reply === SERVICES_IMAGE_URL
        ? {attachment:{type:"image",payload:{url:SERVICES_IMAGE_URL,is_reusable:true}}}
        : {text:reply},
    }
  );
}

async function sendInstagram(externalUserId, reply) {
  if (!env.meta.instagramAccountId) {
    throw new Error("Falta INSTAGRAM_ACCOUNT_ID.");
  }
  return sendInstagramMessageParts(reply, (part) =>
    graphPost(
      env.meta.instagramAccountId + "/messages",
      env.meta.instagramAccessToken || env.meta.facebookPageAccessToken,
      {
        recipient: { id: externalUserId },
        message: { text: part },
      }
    )
  );
}

export async function sendMetaReply(message, reply) {
  if (message.channel === "whatsapp") {
    return sendWhatsApp(message.externalUserId, reply, message.phoneNumberId);
  }
  if (message.channel === "facebook") {
    return sendFacebook(message.externalUserId, reply);
  }
  if (message.channel === "instagram") {
    return sendInstagramMetaReply(message, reply);
  }
  throw new Error("Canal de Meta no reconocido: " + message.channel);
}

function sentMessageId(result) {
  return cleanText(result?.messages?.[0]?.id || result?.message_id) || null;
}

async function recordOutgoingMessage(
  message,
  reply,
  author,
  result,
  error = null,
  db = pool,
  outgoing = null
) {
  const savedOutgoing =
    outgoing || (await createOutgoingMessage(message, reply, author, null, db));
  const status = error ? "failed" : "sent";
  const metaMessageId = sentMessageId(result);

  const saved = await db.query(
    `UPDATE meta_messages
     SET meta_message_id = COALESCE($2, meta_message_id),
         status = $3,
         error_detail = $4,
         processing_attempts = processing_attempts + 1,
         last_attempt_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
               direction, author, message_type, content, status, error_detail,
               processing_attempts, delivery_part_count, delivery_next_part_index,
               delivery_part_message_ids, delivery_parts, meta_timestamp, created_at, updated_at;`,
    [
      savedOutgoing.id,
      metaMessageId,
      status,
      error ? cleanText(error.message || error).slice(0, 1000) : null,
    ]
  );
  return saved.rows[0];
}

async function sendWithRetry(message, reply, send, sleep) {
  const delays = [0, 500, 2_000];
  const parts = message.channel === "instagram"
    ? instagramDeliveryParts(reply)
    : [reply];
  let lastResult;

  for (const part of parts) {
    try {
      lastResult = await sendPartWithRetry(message, part, send, sleep, delays);
    } catch (error) {
      // Meta 131000 is an explicit, transient WhatsApp rejection. Allow two
      // additional spaced attempts only for that code, never after acceptance.
      if (message.channel !== "whatsapp" || error?.nonRetryable ||
          Number(error?.graphErrorCode) !== 131000) throw error;
      let transient = error;
      for (const delay of [5_000, 10_000]) {
        await sleep(delay);
        try {
          lastResult = await send(message, part);
          transient = null;
          break;
        } catch (nextError) {
          if (nextError?.nonRetryable || Number(nextError?.graphErrorCode) !== 131000) throw nextError;
          transient = nextError;
        }
      }
      if (transient) throw transient;
    }
  }

  return lastResult;
}

async function sendPartWithRetry(
  message,
  part,
  send,
  sleep,
  delays = [0, 500, 2_000]
) {
  let lastError;
  for (const delay of delays) {
    if (delay > 0) await sleep(delay);
    try {
      return await send(message, part);
    } catch (error) {
      if (error?.nonRetryable === true) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

const INSTAGRAM_DELIVERY_LOCK_NAMESPACE = "instagram-outgoing:";

async function loadOutgoingForDelivery(id, db) {
  const result = await db.query(
    `SELECT id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
            direction, author, message_type, content, status, error_detail,
            processing_attempts, delivery_part_count, delivery_next_part_index,
            delivery_part_message_ids, delivery_parts, meta_timestamp, created_at, updated_at
     FROM meta_messages
     WHERE id = $1
     LIMIT 1;`,
    [id]
  );
  return result.rows[0] || null;
}

async function initializeInstagramDelivery(outgoingId, parts, db) {
  const result = await db.query(
    `UPDATE meta_messages
     SET delivery_part_count = COALESCE(delivery_part_count, $2),
         delivery_parts = COALESCE(delivery_parts, $3::jsonb),
         updated_at = CASE
           WHEN delivery_part_count IS NULL THEN CURRENT_TIMESTAMP
           ELSE updated_at
         END
     WHERE id = $1
       AND channel = 'instagram'
       AND direction = 'outgoing'
       AND (delivery_part_count IS NULL OR delivery_part_count = $2)
     RETURNING id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
               direction, author, message_type, content, status, error_detail,
               processing_attempts, delivery_part_count, delivery_next_part_index,
               delivery_part_message_ids, delivery_parts, meta_timestamp, created_at, updated_at;`,
    [outgoingId, parts.length, JSON.stringify(parts)]
  );

  if (!result.rows[0]) {
    throw new Error(
      "La división actual del mensaje de Instagram no coincide con el progreso persistido."
    );
  }
  return result.rows[0];
}

async function recordInstagramPartAccepted(
  outgoingId,
  partCount,
  partIndex,
  result,
  db
) {
  const messageId = sentMessageId(result);
  const saved = await db.query(
    `UPDATE meta_messages
     SET delivery_next_part_index = $4,
         delivery_part_message_ids =
           delivery_part_message_ids || jsonb_build_array($5::text),
         meta_message_id = COALESCE($5, meta_message_id),
         error_detail = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
       AND delivery_part_count = $2
       AND delivery_next_part_index = $3
     RETURNING id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
               direction, author, message_type, content, status, error_detail,
               processing_attempts, delivery_part_count, delivery_next_part_index,
               delivery_part_message_ids, delivery_parts, meta_timestamp, created_at, updated_at;`,
    [outgoingId, partCount, partIndex, partIndex + 1, messageId]
  );

  if (!saved.rows[0]) {
    throw new Error(
      "No se pudo guardar el progreso de entrega de Instagram de forma consistente."
    );
  }
  return saved.rows[0];
}

async function finalizeInstagramDelivery(outgoingId, db) {
  const result = await db.query(
    `UPDATE meta_messages
     SET status = 'sent',
         error_detail = NULL,
         processing_attempts = processing_attempts + 1,
         last_attempt_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
       AND delivery_part_count IS NOT NULL
       AND delivery_next_part_index = delivery_part_count
     RETURNING id, channel, external_user_id, meta_message_id, in_reply_to_message_id,
               direction, author, message_type, content, status, error_detail,
               processing_attempts, delivery_part_count, delivery_next_part_index,
               delivery_part_message_ids, delivery_parts, meta_timestamp, created_at, updated_at;`,
    [outgoingId]
  );

  if (!result.rows[0]) {
    throw new Error(
      "Instagram no puede marcar el outgoing como enviado antes de completar todas sus partes."
    );
  }
  return result.rows[0];
}

async function acquireInstagramDeliveryClient(db, outgoingId) {
  const client = typeof db.connect === "function" ? await db.connect() : db;
  let locked = false;
  try {
    await client.query(
      `SELECT pg_advisory_lock(
         hashtextextended($1::text || $2::text, 0)
       );`,
      [INSTAGRAM_DELIVERY_LOCK_NAMESPACE, outgoingId]
    );
    locked = true;
    return {
      client,
      async release() {
        try {
          if (locked) {
            await client.query(
              `SELECT pg_advisory_unlock(
                 hashtextextended($1::text || $2::text, 0)
               );`,
              [INSTAGRAM_DELIVERY_LOCK_NAMESPACE, outgoingId]
            );
          }
        } finally {
          if (typeof client.release === "function") client.release();
        }
      },
    };
  } catch (error) {
    if (typeof client.release === "function") client.release();
    throw error;
  }
}

async function deliverInstagramPersistedOutgoing(
  message,
  outgoing,
  dependencies,
  author
) {
  const lock = await acquireInstagramDeliveryClient(dependencies.db, outgoing.id);
  let current = outgoing;

  try {
    current = await loadOutgoingForDelivery(outgoing.id, lock.client);
    if (!current) throw new Error("No se encontró el outgoing de Instagram.");
    if (["sent", "delivered", "read"].includes(current.status)) return current;

    // Existing in-flight messages keep their legacy split; new messages store
    // an immutable plan that includes separate native button parts.
    const parts = Array.isArray(current.delivery_parts) ? current.delivery_parts
      : current.delivery_part_count != null ? splitInstagramMessage(current.content)
      : instagramDeliveryParts(current.content);
    current = await initializeInstagramDelivery(current.id, parts, lock.client);

    const nextPartIndex = Number(current.delivery_next_part_index);
    if (
      !Number.isInteger(nextPartIndex) ||
      nextPartIndex < 0 ||
      nextPartIndex > parts.length
    ) {
      throw new Error("El progreso persistido de Instagram no es válido.");
    }

    for (let index = nextPartIndex; index < parts.length; index += 1) {
      const result = await sendPartWithRetry(
        message,
        parts[index],
        dependencies.sendReply,
        dependencies.sleep
      );
      current = await recordInstagramPartAccepted(
        current.id,
        parts.length,
        index,
        result,
        lock.client
      );
    }

    return await finalizeInstagramDelivery(current.id, lock.client);
  } catch (error) {
    await dependencies.recordOutgoing(
      message,
      current?.content || outgoing.content,
      author,
      null,
      error,
      lock.client,
      current || outgoing
    );
    throw error;
  } finally {
    await lock.release();
  }
}

async function deliverPersistedOutgoing(
  message,
  outgoing,
  dependencies,
  author = outgoing?.author || "assistant"
) {
  if (["sent", "delivered", "read"].includes(outgoing?.status)) {
    return outgoing;
  }

  // Una aceptación previa de Meta con ID NO implica entrega. Si llegó un
  // estado fallido asíncrono, conservarlo sin reenviar al huésped.
  if (message.channel === "whatsapp" && outgoing?.meta_message_id) {
    return outgoing;
  }

  if (message.channel === "instagram" && outgoing?.id && dependencies.db) {
    return deliverInstagramPersistedOutgoing(
      message,
      outgoing,
      dependencies,
      author
    );
  }

  try {
    const sent = await sendWithRetry(
      message,
      outgoing.content,
      dependencies.sendReply,
      dependencies.sleep
    );
    return await dependencies.recordOutgoing(
      message,
      outgoing.content,
      author,
      sent,
      null,
      dependencies.db || pool,
      outgoing
    );
  } catch (error) {
    await dependencies.recordOutgoing(
      message,
      outgoing.content,
      author,
      null,
      error,
      dependencies.db || pool,
      outgoing
    );
    throw error;
  }
}

// El segundo mensaje de bienvenida se vincula al primer outgoing, no al
// mensaje entrante. Así ambas burbujas quedan registradas por separado sin
// vulnerar el índice único de respuestas y pueden recuperarse tras una caída.
function shouldSendServicesImage(message,outgoing) {
  return classifyServiceInquiry(message.text).kind === "general" &&
    String(outgoing?.content || '').includes(SERVICES_PAGE_URL);
}
async function deliverServicesImageFollowUp(message,primaryOutgoing,dependencies) {
  if(await dependencies.getHandoff(message.channel,message.externalUserId))return;
  const linkedId=primaryOutgoing?.id ?? null;
  const saved=linkedId ? await dependencies.findOutgoing(linkedId) : null;
  if(saved?.meta_message_id || ["sent","delivered","read"].includes(saved?.status))return saved;
  const outgoing=saved || await dependencies.createOutgoing(message,SERVICES_IMAGE_URL,"assistant",linkedId);
  return deliverPersistedOutgoing(message,outgoing,dependencies,"assistant");
}

export async function sendManualMetaMessage(
  channel,
  externalUserId,
  text,
  db = pool
) {
  validateConversation(channel, externalUserId);
  const reply = cleanText(text);
  if (!reply || reply.length > 4000) {
    const error = new Error("El mensaje debe tener entre 1 y 4000 caracteres.");
    error.statusCode = 400;
    throw error;
  }

  const target = normalizedMessage({
    channel,
    externalUserId,
    messageId: "assistant-confirmation." + crypto.randomUUID(),
    text: reply,
    messageType: "text",
    timestamp: String(Math.floor(Date.now() / 1000)),
  });

  await setHandoffState(channel, externalUserId, true, db);
  const outgoing = await createOutgoingMessage(target, reply, "admin", null, db);

  if (channel === "instagram") {
    return deliverPersistedOutgoing(
      target,
      outgoing,
      {
        db,
        sendReply: sendMetaReply,
        recordOutgoing: recordOutgoingMessage,
        sleep: (milliseconds) =>
          new Promise((resolve) => setTimeout(resolve, milliseconds)),
      },
      "admin"
    );
  }

  try {
    const result = await sendWithRetry(
      target,
      reply,
      sendMetaReply,
      (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
    );
    return await recordOutgoingMessage(
      target,
      reply,
      "admin",
      result,
      null,
      db,
      outgoing
    );
  } catch (error) {
    await recordOutgoingMessage(
      target,
      reply,
      "admin",
      null,
      error,
      db,
      outgoing
    );
    throw error;
  }
}

export async function sendAssistantMetaMessage(
  channel,
  externalUserId,
  text,
  db = pool
) {
  validateConversation(channel, externalUserId);
  const reply = cleanText(text);
  if (!reply || reply.length > 4000) {
    const error = new Error("El mensaje debe tener entre 1 y 4000 caracteres.");
    error.statusCode = 400;
    throw error;
  }

  const target = normalizedMessage({
    channel,
    externalUserId,
    messageId: "",
    text: reply,
    messageType: "text",
    timestamp: "",
  });
  const outgoing = await createOutgoingMessage(target, reply, "assistant", null, db);
  return deliverPersistedOutgoing(
    target,
    outgoing,
    {
      db,
      sendReply: sendMetaReply,
      recordOutgoing: recordOutgoingMessage,
      sleep: (milliseconds) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds)),
    },
    "assistant"
  );
}

// An older recovered turn must never change a conversation already answered later.
export async function supersededConsultationTurn(message,incomingId,db=pool) {
  if(!incomingId)return false;
  const newer=await db.query(`SELECT 1 FROM public.meta_messages i
    JOIN public.meta_messages o ON o.in_reply_to_message_id=i.id
      AND o.channel=i.channel AND o.external_user_id=i.external_user_id
    WHERE i.channel=$1 AND i.external_user_id=$2 AND i.id>$3
      AND i.direction='incoming' AND i.author='client'
      AND o.direction='outgoing' AND o.author='assistant'
      AND (o.meta_message_id IS NOT NULL OR o.status IN ('sent','delivered','read'))
    LIMIT 1`,[message.channel,message.externalUserId,incomingId]);
  return newer.rows.length>0;
}
// A withdrawal may arrive while the independent review is running.
// Limit the read to newer messages belonging to this chat.
export async function inspectPendingContact(message,incomingId,db=pool,review=reviewFollowUps,reason="guest_request") {
  const read=async()=> (await db.query(
    "SELECT id,content,message_type,author FROM public.meta_messages WHERE channel=$1 AND external_user_id=$2 AND id>$3 "+
    "AND (direction='incoming' OR author='admin') ORDER BY id ASC",
    [message.channel,message.externalUserId,incomingId])).rows;
  let rows=await read();
  for(let pass=0;pass<2;pass++){
    const result=await assessFollowUps(message,rows,review,reason);
    if(result.reviewed){
      const latest=await read();
      if(JSON.stringify(latest)!==JSON.stringify(rows)){rows=latest;continue;}
    }
    return {...result,sourceId:rows.at(-1)?.id ?? incomingId};
  }
  return {status:"superseded"};
}

// Compatibility for callers that only need to know if sending is safe.
// The delivery path uses the full decision, never a missing value as consent.
export async function pendingContact(...args){
  const result=await inspectPendingContact(...args);
  return result.status==="ready"?{sourceId:result.sourceId,text:result.text}:null;
}

export async function contactWithdrawn(message,incomingId,db=pool) {
  return !(await pendingContact(message,incomingId,db));
}

export async function hasFollowingStayFragment(message,incomingId,db=pool) {
  if(!incomingId || message.messageType!=="text" || !isStayFactFragment(message.text)) return false;
  const next=await db.query(`SELECT n.content,n.message_type FROM public.meta_messages i
    JOIN public.meta_messages n ON n.channel=i.channel AND n.external_user_id=i.external_user_id
      AND n.id>i.id AND n.direction='incoming' AND n.author='client'
      AND n.created_at<=i.created_at+interval '8 seconds'
    WHERE i.id=$3 AND i.channel=$1 AND i.external_user_id=$2
    ORDER BY n.id ASC LIMIT 1`,[message.channel,message.externalUserId,incomingId]);
  return next.rows[0]?.message_type==="text" && isStayFactFragment(next.rows[0].content);
}
export async function processMetaMessage(message, overrides = {}) {
  const mockedPersistence = overrides.claim !== undefined;
  const dependencies = {
    db: overrides.db ?? (mockedPersistence ? null : pool),
    claim: overrides.claim ?? claimMessage,
    release: overrides.release ?? releaseMessageClaim,
    complete: overrides.complete ?? completeMessage,
    getHandoff: overrides.getHandoff ?? getHandoffState,
    setHandoff: overrides.setHandoff ?? setHandoffState,
    notifyHumanAssistance: overrides.notifyHumanAssistance ?? (mockedPersistence ? async () => {} : enqueueHumanAssistanceEmail),
    humanAssistanceContext: overrides.humanAssistanceContext ??
      (mockedPersistence ? async () => ({ offered: false, awaitingConfirmation: false }) : getHumanAssistanceContext),
    updateHandoffContext: overrides.updateHandoffContext ?? updateGlobalReservationContextForHandoff,
    loadHistory: overrides.loadHistory ?? getRecentConversationHistory,
    generateReply: overrides.generateReply ?? generateAiReply,
    reviewContact: overrides.reviewContact ?? reviewContact,
    reviewFollowUps: overrides.reviewFollowUps ?? reviewFollowUps,
    isFirstMetaIncomingMessage: overrides.isFirstMetaIncomingMessage ??
      (mockedPersistence ? async () => false : isFirstMetaIncomingMessage),
    sendReply: overrides.sendReply ?? sendMetaReply,
    findOutgoing:
      overrides.findOutgoing ??
      (mockedPersistence ? async () => null : findAssistantOutgoingForIncoming),
    findProcessing: overrides.findProcessing ??
      (mockedPersistence ? async () => null : (id) => findAssistantOutgoingForIncoming(id, overrides.db ?? pool, "system")),
    createOutgoing:
      overrides.createOutgoing ??
      (mockedPersistence
        ? async (_message, reply, author) => ({
            id: null,
            content: reply,
            author,
            status: "pending",
          })
        : createOutgoingMessage),
    recordOutgoing: overrides.recordOutgoing ?? recordOutgoingMessage,
    sleep:
      overrides.sleep ??
      ((milliseconds) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds))),
  };

  const createOutgoing=dependencies.createOutgoing;
  dependencies.createOutgoing=(target,content,author,parentId)=>createOutgoing(
    target, author === "admin" || content === SERVICES_IMAGE_URL ? content : withAssistantEmoji(content), author, parentId
  );
  const claimed = await dependencies.claim(message);
  if (!claimed) {
    return { status: "duplicate" };
  }

  const incomingId = typeof claimed === "object" ? claimed.id : null;

  try {
    // A bulk attention change invalidates a turn already being generated.
    // Check again before every actual Meta send, including retries and parts.
    // An HTTP request already accepted by Meta cannot be recalled.
    let confirmingHumanRequest = false;
    let grantId=null;
    if (!mockedPersistence) {
      const readGrant = () => individualGrant(dependencies.db,message.channel,message.externalUserId,incomingId);
      const initial = incomingId && await readGrant();
      if (!initial) {
        await dependencies.complete(message);
        return { status: "handoff_active" };
      }
      grantId=initial;
      dependencies.getHandoff = async () => (await readGrant()) !== initial;
    }
    const readGeneral = overrides.getGeneralAttention ??
      (mockedPersistence ? null : () => getGeneralAttention(dependencies.db));
    const generalAttention = readGeneral ? await readGeneral() : null;
    if (readGeneral) {
      const send = dependencies.sendReply;
      dependencies.sendReply = async (...args) => {
        const current = await readGeneral();
        if ((!mockedPersistence && !confirmingHumanRequest && await dependencies.getHandoff()) ||
            current.mode !== generalAttention.mode ||
            String(current.updated_at) !== String(generalAttention.updated_at)) {
          throw Object.assign(new Error("El modo general cambió durante el turno."), {
            code: "META_GENERAL_ATTENTION_CHANGED", nonRetryable: true,
          });
        }
        return send(...args);
      };
    }
    if (incomingId && consultationEnabled() &&
        (!mockedPersistence || overrides.supersededTurn) &&
        await (overrides.supersededTurn ?? supersededConsultationTurn)(message,incomingId,dependencies.db)) {
      await dependencies.complete(message);
      return {status:"superseded_consultation_turn"};
    }
    if (incomingId) {
      const existingOutgoing = await dependencies.findOutgoing(incomingId);
      if (existingOutgoing) {
        // Un operador pudo contestar desde WhatsApp Business o el panel
        // durante la caída. No recuperar respuestas automáticas bajo handoff.
        if (await dependencies.getHandoff(message.channel, message.externalUserId) &&
            (![HUMAN_ASSISTANCE_REPLY,...variants("human")].includes(existingOutgoing.content) || generalAttention?.mode === "manual")) {
          await dependencies.complete(message);
          return { status: "handoff_active_during_recovery" };
        }
        // Un ID de Meta confirma aceptación previa. No equivale a entrega,
        // pero tampoco permite un reenvío automático durante la recuperación.
        const acceptedByMeta = message.channel === "whatsapp" &&
          Boolean(existingOutgoing.meta_message_id);
        if (!acceptedByMeta) {
          await deliverPersistedOutgoing(
            message,
            existingOutgoing,
            dependencies,
            "assistant"
          );
        }

        // Recover a requested services image without repeating accepted text.
        if(shouldSendServicesImage(message,existingOutgoing)) {
          await deliverServicesImageFollowUp(message,existingOutgoing,dependencies);
        }
        await dependencies.complete(message);
        return { status: acceptedByMeta
          ? "outgoing_already_accepted_by_meta" : "replied_recovered" };
      }
    }

    if (
      await dependencies.getHandoff(message.channel, message.externalUserId)
    ) {
      if (message.messageType === "text" && message.text) {
        try {
          await dependencies.updateHandoffContext({
            channel: message.channel,
            externalUserId: message.externalUserId,
            message: message.text,
          });
        } catch (error) {
          console.warn(JSON.stringify({
            component: "meta_webhook",
            event: "handoff_context_update_failed",
            channel: message.channel,
            errorCode: cleanText(error?.code) || "unknown",
          }));
        }
      }
      await dependencies.complete(message);
      return { status: "handoff_active" };
    }

    // Let closely spaced standalone guest facts share one answer, without skipping questions or consent.
    if (!mockedPersistence && incomingId && consultationEnabled() && message.messageType === "text" && isStayFactFragment(message.text)) {
      await dependencies.sleep(3500);
      if (await dependencies.getHandoff(message.channel,message.externalUserId)) {
        await dependencies.complete(message);
        return {status:"handoff_active"};
      }
      if (await hasFollowingStayFragment(message,incomingId,dependencies.db)) {
        await dependencies.complete(message);
        return {status:"grouped_stay_facts"};
      }
    }
    // Reuse a bounded, channel-specific history across language, interest and AI.
    // Only earlier, delivered messages are relevant to this turn.
    const recent = !mockedPersistence && incomingId && consultationEnabled()
      ? (await dependencies.db.query(
          `SELECT author,content,created_at FROM public.meta_messages
           WHERE channel=$1 AND external_user_id=$2 AND id<$3
             AND created_at>=now()-interval '24 hours' AND message_type='text'
             AND author IN ('client','assistant','admin') AND content<>''
             AND (direction='incoming' OR status IN ('sent','delivered','read'))
           ORDER BY id DESC LIMIT 12`,[message.channel,message.externalUserId,incomingId]
        )).rows.reverse() : null;
    const lang = consultationEnabled() ? guestLanguage(message.text,recent||[]) : "es";
    const guestMessage = {...message,lang};
    // All handoffs use the same durable outbox keyed by the inbound message.
    const requestAdvisor = async (reply,reason="guest_request") => {
      if (await dependencies.getHandoff(message.channel,message.externalUserId)) {
        await dependencies.complete(message);
        return {status:"handoff_active"};
      }
      let sourceId=incomingId;
      if(consultationEnabled() && incomingId && (!mockedPersistence || overrides.contactWithdrawn || overrides.pendingContact || overrides.inspectPendingContact)){
        const pending=overrides.contactWithdrawn
          ? (await overrides.contactWithdrawn(message,incomingId,dependencies.db) ? null : {sourceId:incomingId,text:message.text})
          : await (overrides.inspectPendingContact ?? overrides.pendingContact ?? inspectPendingContact)(message,incomingId,dependencies.db,dependencies.reviewFollowUps,reason);
        if(!pending || pending.status==="cancelled"){
          await dependencies.complete(message);
          return {status:"contact_withdrawn"};
        }
        if(pending.status==="superseded" || await dependencies.getHandoff(message.channel,message.externalUserId)){
          await dependencies.complete(message);
          return {status:"contact_superseded"};
        }
        if(pending.status==="review"){
          // Only persist non-actionable details of an authorized request.
          // A question or pause instead leaves the newer chat turn in control.
          let status="contact_clarification";
          if(pending.reviewOnly){
            const saved=await dependencies.notifyHumanAssistance(message,incomingId,dependencies.db,
              pending.sourceId,grantId,reason,true);
            status=saved===false?"contact_superseded":"contact_review";
          }
          await dependencies.complete(message);
          return {status,reason};
        }
        sourceId=pending.sourceId;
        if(reason==="guest_request" && pending.text!==message.text &&
            explicitExcess(pending.text,approvedLimits(policies))){
          reason="special_stay";
          reply=specialStay(lang).reply;
        }
      }
      // In production the durable enqueue and the per-chat takeover commit
      // together. Only an injected transport needs a separate handoff hook.
      const queued=await dependencies.notifyHumanAssistance(message,incomingId,dependencies.db,sourceId,grantId,reason);
      if(queued===false){
        await dependencies.complete(message);
        return {status:"contact_superseded"};
      }
      if(mockedPersistence || overrides.notifyHumanAssistance)
        await dependencies.setHandoff(message.channel, message.externalUserId, true);
      confirmingHumanRequest = true;
      const outgoing = await dependencies.createOutgoing(message,reply,"assistant",incomingId);
      await deliverPersistedOutgoing(message,outgoing,dependencies,"assistant");
      await dependencies.complete(message);
      return {status:"handoff_requested",reason};
    };
    let policies;
    let intent = contactIntent(message.text);
    if (message.messageType === "text") {
      const choiceHistory = consultationEnabled() ? (recent ?? (overrides.loadHistory ? await overrides.loadHistory(message.channel,message.externalUserId,message.messageId) : [])) : [];
      let choice = reservationChoiceAction(message.text,choiceHistory || [],lang);
      const lastClient=choiceHistory?.at(-1);
      const combined=lastClient?.author==="client" && joinChannelChange(lastClient.content,message.text);
      const clarifyMedium=ambiguousRestriction(message.text) || (combined && ambiguousRestriction(combined));
      if(clarifyMedium)choice="clarify";
      // Only the newer turn should ask for clarification, never the stale request.
      if(choice==="human" && contactPaused(message.text))choice="clarify";
      if(!choice && intent.kind==="none" && choiceHistory?.at(-1)?.author==="client"){
        // A previous request can suggest clarification, never authorize a
        // transfer from the newer turn. Do not cross a reply or withdrawal.
        const turns=choiceHistory.slice(-8);
        const start=turns.findLastIndex(turn=>turn.author==="client" && contactIntent(turn.content).authorized);
        if(start>=0 && turns.slice(start+1).every(turn=>
          turn.author==="client" && preservesContact(turn.content,turns[start].content))){
          const kind=followUpKind(message.text,turns[start].content);
          // If the approved turn succeeded, the manual gate already owns
          // the chat. Otherwise recover an unresolved preference with the
          // menu, never by inferring authorization from the previous turn.
          if(["pause","time","channel"].includes(kind) ||
             (kind==="detail" && conflictingContactDetails([...turns.slice(start).map(t=>t.content),message.text])))choice="clarify";
          if(kind==="unknown"){
            const labels=await classifyUpdates(dependencies.reviewFollowUps,message,"guest_request",[message.text]);
            if(labels?.[0]==="withdraw")choice="ai";
            else if(!labels || labels[0]!=="revision")choice="clarify";
          }
        }
      }
      if(choice==="human" && intent.kind==="decline")choice="ai";
      if(choice==="human" && intent.kind==="information")choice="clarify";
      const selectedAdvisor = choice==="human" && /^\s*(?:(?:opci[oó]n|option|op[cç][aã]o)\s+)?2(?: por favor)?[.!]?\s*$/i.test(message.text);
      const candidate = choice==="human" || (!choice && intent.authorized);
      // A numbered answer is scoped to the immediately preceding menu.
      // For free text, neither a keyword nor the model alone may notify staff.
      if(consultationEnabled() && candidate && !selectedAdvisor){
        let verdict="unclear";
        try {
          verdict=await dependencies.reviewContact({message:message.text,channel:message.channel,
            externalUserId:message.externalUserId,afterMenu:choice==="human"});
        }catch{
          console.warn("No se pudo comprobar la intención de contacto.");
        }
        if(verdict!=="request" || intent.kind==="decline"){
          const refused=verdict==="decline" || intent.kind==="decline";
          intent={kind:refused?"decline":"unclear",authorized:false};
          choice=refused?"ai":"clarify";
        }
      }
      const direct = choice==="human" || (choice===null && intent.authorized);
      const declinedContact = intent.kind==="decline" && /asesor|recepci[oó]n|contact|transf|comuni|deriv|llam|pasen|pases|escrib/i.test(message.text);
      const onlyContact = declinedContact && !/tarifa|precio|cu[aá]nto|foto|habitaci|servicio|noche|adulto|persona[s]?\b|ubicaci/i.test(message.text);
      // Check explicit special stays even when the guest also requests staff.
      if (consultationEnabled() && (!choice || direct) && !isOpeningGreetingOnly(message.text)) {
        const readPolicies = overrides.loadPolicies ?? (mockedPersistence ? async()=>({}) : getHotelGuestPolicyRulesService);
        policies = await readPolicies(dependencies.db);
        if (intent.kind!=="decline" && explicitExcess(message.text,approvedLimits(policies))) {
          return await requestAdvisor(specialStay(lang).reply,"special_stay");
        }
      }
      if (direct) return await requestAdvisor(localized(lang,"human",HUMAN_ASSISTANCE_REPLY));
      if (consultationEnabled() && (choice || onlyContact || intent.kind==="unclear" || isReservationContactRequest(message.text))) {
        if (await dependencies.getHandoff(message.channel,message.externalUserId)) {
          await dependencies.complete(message);
          return {status:"handoff_active"};
        }
        const reply = clarifyMedium
          ? "Entendido, no solicitaré una llamada. ¿Prefieres seguir aquí o que un asesor te escriba? Si deseas que te escriba, indica el medio en tu solicitud."
          : choice === "ai" || onlyContact ? reservationContinueReply(lang) : reservationChoiceOffer(lang);
        const outgoing = await dependencies.createOutgoing(message,reply,"assistant",incomingId);
        await deliverPersistedOutgoing(message,outgoing,dependencies,"assistant");
        await dependencies.complete(message);
        return {status:"replied"};
      }
      const yes = isHumanContactConfirmation(message.text);
      const no = isContinueWithAiConfirmation(message.text);
      const pending = (yes || no) && (!consultationEnabled() || (choiceHistory?.at(-1)?.author==="assistant" && choiceHistory.at(-1).content===HUMAN_ASSISTANCE_OFFER)) &&
        (await dependencies.humanAssistanceContext(message.channel, message.externalUserId)).awaitingConfirmation;
      if (pending) {
        if (yes) return await requestAdvisor(localized(lang,"human",HUMAN_ASSISTANCE_REPLY));
        if (await dependencies.getHandoff(message.channel, message.externalUserId)) {
          await dependencies.complete(message);
          return { status: "handoff_active" };
        }
        const reply = localized(lang,"presence",SPECIFIC_INQUIRY_REPLY);
        const outgoing = await dependencies.createOutgoing(message, reply, "assistant", incomingId);
        await deliverPersistedOutgoing(message, outgoing, dependencies, "assistant");
        await dependencies.complete(message);
        return { status: "replied" };
      }
    }

    // Explicit availability consent is separate from generic human assistance.
    if (!mockedPersistence && incomingId) {
      const interest = await interestTurn(guestMessage,incomingId,dependencies.db);
      if (interest) {
        if (interest.skip) {
          await dependencies.complete(message);
          return {status:"superseded_consultation_turn"};
        }
        if (await dependencies.getHandoff(message.channel,message.externalUserId)) {
          await dependencies.complete(message);
          return {status:"handoff_active_after_generation"};
        }
        const outgoing = await dependencies.createOutgoing(message,interest.reply,"assistant",incomingId);
        await deliverPersistedOutgoing(message,outgoing,dependencies,"assistant");
        await dependencies.complete(message);
        return {status:"replied"};
      }
    }

    if (message.messageType !== "text") {
      const outgoing = await dependencies.createOutgoing(
        message,
        localized(lang,"text",UNSUPPORTED_MESSAGE_REPLY),
        "assistant",
        incomingId
      );
      await deliverPersistedOutgoing(message, outgoing, dependencies, "assistant");
      await dependencies.complete(message);
      return { status: "unsupported" };
    }

    const history = recent ?? await dependencies.loadHistory(
      message.channel,
      message.externalUserId,
      message.messageId
    );
    const greetingOnly = isOpeningGreetingOnly(message.text);
    // Greetings retain the approved welcome; new WhatsApp commercial sessions
    // also receive it after scope validation. Photos and social links require a request.
    const firstMessage = greetingOnly;

    const welcome = firstMessage ? localized(lang,"welcome",globalAssistantWelcome(message.text)) : "";

    let reply;
    const brochureReady = Boolean(brochureConfig(process.env, message.channel)) && brochureInboundEligible(message);
    const brochureRequested = brochureReady && explicitBrochureRequest(message.text);
    let brochureEligible = greetingOnly;
    let newCommercialSession = false;
    if (!greetingOnly && brochureReady && !mockedPersistence && incomingId) {
      try {
        newCommercialSession = await isNewBrochureConversation(dependencies.db, message, incomingId);
      } catch {
        // A welcome lookup failure must not block the answer.
        console.warn(JSON.stringify({component:"meta_webhook",event:"welcome_session_lookup_failed"}));
      }
    }
    let handoffActivatedByThisTurn = false;
    let welcomeSentWithProcessing = false;
    if (greetingOnly) {
      reply = welcome;
    } else if (brochureRequested) {
      reply = (newCommercialSession ? localized(lang,"welcome",globalAssistantWelcome(message.text)) + "\n\n" : "") +
        localized(lang,"pdf","Con gusto. Te compartimos nuestra revista informativa de Casa Huéspedes Pimentel. 🌊");
      brochureEligible = true;
    } else {
      // Incluso en el primer mensaje, el filtro de alcance debe ejecutarse
      // antes de mostrar el catálogo: un pedido ajeno no recibe precios.
      const result = await dependencies.generateReply({
        channel: message.channel,
        externalUserId: message.externalUserId,
        message: message.text,
        history,
      }, {
        policies,
        onProcessing: async (text) => {
          if (await dependencies.getHandoff(message.channel, message.externalUserId)) return;
          const outgoing = await dependencies.findProcessing(incomingId) ||
            await dependencies.createOutgoing(message, firstMessage ? welcome + "\n\n" + text : text, "system", incomingId);
          await deliverPersistedOutgoing(message, outgoing, dependencies, "system");
          welcomeSentWithProcessing = firstMessage;
        },
      });
      if (result.mode === "special_stay" && intent.kind!=="decline") return await requestAdvisor(result.reply,"special_stay");
      if (result.mode === "special_stay") {
        result.mode="consultation_information";
        result.reply="Respetaré tu decisión de no solicitar contacto. Para este grupo, recepción prepara una propuesta personalizada cuando tú lo solicites.";
      }
      brochureEligible = result.mode === "consultation_information";
      if (!mockedPersistence && incomingId && result.mode === "consultation_information" && directInterest(message.text)) {
        result.reply = await addInterestInvitation(guestMessage,incomingId,result.reply,dependencies.db);
      }
      if (result.mode === "human_review_required" && consultationEnabled()) {
        // Model requests for review are not authorization to pause consultation.
        reply = result.reply;
        if (availabilityInterestEnabled() && directInterest(message.text)) reply = !mockedPersistence && incomingId
          ? await addInterestInvitation(guestMessage,incomingId,reply,dependencies.db)
          : (hasOffer(reply) ? reply : reply+"\n\n"+INVITE);
      } else if (result.mode === "human_review_required") {
        // La IA puede solicitar revisión mientras el personal toma el chat
        // desde WhatsApp Business. Evitar una respuesta automática tardía y
        // no sobrescribir el inicio de la atención humana ya registrada.
        if (await dependencies.getHandoff(message.channel, message.externalUserId)) {
          await dependencies.complete(message);
          return { status: "handoff_active_after_generation" };
        }
        await dependencies.setHandoff(message.channel, message.externalUserId, true);
        handoffActivatedByThisTurn = true;
        reply = result.reply;
      } else if (["outside_hotel_scope", "specific_inquiry"].includes(result.mode)) {
        reply = result.reply;
      } else {
        reply = result.estimated ? result.reply : newCommercialSession && brochureEligible
          ? localized(lang,"welcome",globalAssistantWelcome(message.text)) + "\n\n" + result.reply
          : firstMessage && !welcomeSentWithProcessing ? welcome + "\n\n" + result.reply : result.reply;
      }
    }

    // Un agente pudo responder desde WhatsApp Business mientras OpenAI
    // estaba generando texto. Evitamos responder a un turno ya atendido.
    if (!handoffActivatedByThisTurn &&
        await dependencies.getHandoff(message.channel, message.externalUserId)) {
      await dependencies.complete(message);
      return { status: "handoff_active_after_generation" };
    }

    const outgoing = await dependencies.createOutgoing(
      message,
      reply,
      "assistant",
      incomingId
    );
    const delivered = await deliverPersistedOutgoing(message, outgoing, dependencies, "assistant");
    if (!mockedPersistence && !handoffActivatedByThisTurn &&
        delivered?.meta_message_id && ["sent","delivered","read"].includes(delivered.status)) {
      await deliverBrochureFollowUp(message, delivered, dependencies, brochureEligible);
    }
    if(shouldSendServicesImage(message,outgoing)) {
      await deliverServicesImageFollowUp(message,outgoing,dependencies);
    }
    await dependencies.complete(message);

    return { status: "replied" };
  } catch (error) {
    if (error?.code === "META_GENERAL_ATTENTION_CHANGED") {
      await dependencies.complete(message);
      return { status: "general_attention_changed" };
    }
    await dependencies.release(message, error);
    throw error;
  }
}

