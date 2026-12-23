import test from "node:test";
import assert from "node:assert/strict";
import { getGeneralAttention, setGeneralAttention } from "../src/modules/meta/meta.attention.js";

function fixture({ fail = false } = {}) {
  const calls = [];
  const client = {
    async query(sql, args) {
      calls.push({ sql, args });
      if (sql.includes("UPDATE public.meta_attention_settings"))
        return { rows: [{ updated_at: "2026-12-23T12:00:00Z" }] };
      if (sql.includes("UPDATE public.meta_conversations")) {
        if (fail) throw new Error("database error");
        return { rowCount: 4 };
      }
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); },
  };
  return { calls, db: { async connect() { return client; } } };
}

test("general attention reads persisted default", async () => {
  const result = await getGeneralAttention({ query: async () => ({ rows: [{ manual_default: true }] }) });
  assert.equal(result.mode, "manual");
  await assert.rejects(getGeneralAttention({ query: async () => ({ rows: [] }) }));
});

test("manual applies to all channels in one transaction without touching resolution", async () => {
  const { db, calls } = fixture();
  const result = await setGeneralAttention("manual", db);
  assert.equal(result.changed, 4);
  assert.equal(calls[0].sql, "BEGIN");
  assert.match(calls[1].sql, /LOCK TABLE/);
  assert.deepEqual(calls[2].args, [true]);
  assert.deepEqual(calls[3].args, [true, ["whatsapp", "instagram", "facebook"]]);
  assert.doesNotMatch(calls[3].sql, /\bresolved_at\s*=/);
  assert.equal(calls[4].sql, "COMMIT");
  assert.equal(calls[5].sql, "RELEASE");
});

test("AI releases unapproved handoff context, preserving approved reservations", async () => {
  const { db, calls } = fixture();
  const result = await setGeneralAttention("ai", db);
  assert.equal(result.mode, "ai");
  assert.deepEqual(calls[2].args, [false]);
  assert.match(calls[4].sql, /NOT \(a.booking_context->'whatsapp_mvp' \? 'staff_confirmation'\)/);
  assert.equal(calls[5].sql, "COMMIT");
});

test("failure rolls back settings and conversations", async () => {
  const { db, calls } = fixture({ fail: true });
  await assert.rejects(setGeneralAttention("manual", db), /database error/);
  assert.equal(calls.at(-2).sql, "ROLLBACK");
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("reject invalid mode before opening transaction", async () => {
  await assert.rejects(setGeneralAttention("invalid", {}), { statusCode: 400 });
});
