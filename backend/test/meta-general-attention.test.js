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

test("even an internal caller cannot enable AI globally",async()=>{
  const {db,calls}=fixture();
  await assert.rejects(setGeneralAttention("ai",db),{statusCode:409});
  assert.deepEqual(calls,[]);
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

import {pool} from "../src/config/db.js";
import {updateHandoffController} from "../src/modules/meta/meta.controller.js";

test("el cambio individual registra el operador autenticado sin incluir el contacto",async t=>{
  const logs=[];
  t.mock.method(console,"info",line=>logs.push(JSON.parse(line)));
  t.mock.method(pool,"query",async()=>({rows:[{updated_at:"2026-12-28T12:00:00Z"}]}));
  const request={params:{channel:"whatsapp",externalUserId:"private-guest"},user:{id:7},
    body:{active:false,operatorId:123}};
  for (const active of [false,true]){
    await updateHandoffController({...request,body:{...request.body,active}},
      {json:payload=>assert.equal(payload.success,true)},error=>{throw error;});
  }
  assert.deepEqual(logs.map(x=>x.mode),["ai","manual"]);
  assert.ok(logs.every(x=>x.operatorId===7 && x.reason==="panel_switch" && x.changedAt));
  assert.equal(logs[0].senderTag,logs[1].senderTag);
  assert.ok(!JSON.stringify(logs).includes("private-guest"));
});
