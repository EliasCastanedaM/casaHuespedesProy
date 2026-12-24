// A global release or a missing row is never a per-conversation opt-in.
// Compare timestamps in PostgreSQL so a retry cannot cross an opt-in boundary.
export async function individualGrant(db, channel, user, incomingId = null) {
  if (!["whatsapp","instagram","facebook"].includes(channel)) return null;
  const {rows} = await db.query(`
    SELECT c.handoff_resolved_at::text AS grant_id
    FROM public.meta_conversations c
    JOIN public.meta_attention_settings s ON s.singleton AND s.manual_default
    WHERE c.channel=$1 AND c.external_user_id=$2
      AND c.handoff_active IS FALSE AND c.paused_by_general IS FALSE
      AND c.handoff_resolved_at > s.updated_at
      AND ($3::text IS NULL OR EXISTS (
        SELECT 1 FROM public.meta_messages m
        WHERE m.id::text=$3 AND m.channel=c.channel AND m.external_user_id=c.external_user_id
          AND m.direction='incoming' AND m.created_at >= c.handoff_resolved_at
          AND (m.meta_timestamp IS NULL OR m.meta_timestamp >= c.handoff_resolved_at)
      ))`,
    [channel,user,incomingId]);
  return rows[0]?.grant_id || null;
}
