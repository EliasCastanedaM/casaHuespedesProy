import { pool } from "../../config/db.js";

const CHANNELS = ["whatsapp", "instagram", "facebook"];

export async function getGeneralAttention(db = pool) {
  const result = await db.query(
    "SELECT manual_default, updated_at FROM public.meta_attention_settings WHERE singleton = true"
  );
  const row = result.rows[0];
  if (!row || typeof row.manual_default !== "boolean") {
    throw new Error("Configuración general de atención no disponible.");
  }
  return { mode: row.manual_default ? "manual" : "ai", updated_at: row.updated_at };
}

export async function setGeneralAttention(mode, db = pool) {
  if (!["manual", "ai"].includes(mode)) {
    throw Object.assign(new Error("Modo de atención inválido."), { statusCode: 400 });
  }
  const active = mode === "manual";
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // Serializar el cambio general con las escrituras de conversaciones.
    // Los nuevos chats reciben el valor persistente por defecto de la migración.
    await client.query("LOCK TABLE public.meta_conversations IN SHARE ROW EXCLUSIVE MODE");
    const settings = await client.query(
      `UPDATE public.meta_attention_settings
       SET manual_default = $1, updated_at = CURRENT_TIMESTAMP
       WHERE singleton = true RETURNING updated_at`, [active]
    );
    if (settings.rows.length !== 1) throw new Error("Configuración general no disponible.");
    const updated = await client.query(
      `UPDATE public.meta_conversations
       SET handoff_active = $1, paused_by_general = $1,
           handoff_requested_at = CASE WHEN $1 THEN CURRENT_TIMESTAMP ELSE handoff_requested_at END,
           handoff_resolved_at = CASE WHEN $1 THEN NULL ELSE CURRENT_TIMESTAMP END,
           updated_at = CURRENT_TIMESTAMP
       WHERE channel = ANY($2::text[])
         AND handoff_active IS DISTINCT FROM $1
         -- Global IA changes the default but keeps conversations already in manual handoff.
         AND ($1 IS TRUE OR paused_by_general IS TRUE)`,
      [active, CHANNELS]
    );
    // Igual que el control individual existente: liberar borradores sin
    // aprobación comercial, nunca reservas ya aprobadas ni mensajes.
    if (!active) {
      await client.query(
        `UPDATE public.ai_conversations a
         SET booking_context = jsonb_set(
           a.booking_context, '{whatsapp_mvp}',
           ((a.booking_context -> 'whatsapp_mvp') - 'awaiting'::text) || '{"state":"browsing"}'::jsonb,
           false
         ), updated_at = CURRENT_TIMESTAMP
         WHERE a.channel = ANY($1::text[])
           AND a.booking_context->'whatsapp_mvp'->>'state' = 'handoff'
           AND NOT (a.booking_context->'whatsapp_mvp' ? 'staff_confirmation')
           AND EXISTS (SELECT 1 FROM public.meta_conversations c
                       WHERE c.channel=a.channel AND c.external_user_id=a.external_user_id
                         AND c.handoff_active IS DISTINCT FROM TRUE)`,
        [CHANNELS]
      );
    }
    await client.query("COMMIT");
    return { mode, updated_at: settings.rows[0].updated_at, changed: updated.rowCount };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
