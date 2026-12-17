import test from "node:test";
import assert from "node:assert/strict";
import {
  canChangeConversationMode,
  canChangeConversationResolution,
  canComposeManualMessage,
  canSendManualMessage,
} from "../src/pages/admin/messageInteractionPolicy.js";

for (const channel of ["whatsapp", "instagram", "facebook"]) {
  test(`${channel}: permite pasar IA a humano y escribir cuando el chat está tomado`, () => {
    const conversation = {
      channel,
      handoff_active: false,
      resolved_at: null,
    };
    assert.equal(canChangeConversationMode(conversation, false), true);
    assert.equal(canComposeManualMessage(conversation, false), false);
    assert.equal(canSendManualMessage(conversation, false, "Hola"), false);

    const human = { ...conversation, handoff_active: true };
    assert.equal(canChangeConversationMode(human, false), true);
    assert.equal(canComposeManualMessage(human, false), true);
    assert.equal(canSendManualMessage(human, false, "Respuesta manual"), true);
    assert.equal(canSendManualMessage(human, false, "   "), false);
    assert.equal(canSendManualMessage(human, true, "Respuesta manual"), false);
  });

  test(`${channel}: permite reabrir chats resueltos pero no contestar antes`, () => {
    const resolved = { channel, handoff_active: true, resolved_at: "2026-11-01T12:00:00Z" };
    assert.equal(canChangeConversationResolution(resolved, false), true);
    assert.equal(canChangeConversationMode(resolved, false), false);
    assert.equal(canComposeManualMessage(resolved, false), false);
    assert.equal(canSendManualMessage(resolved, false, "Hola"), false);
  });
}

test("no permite acciones de conversaciones inexistentes o durante guardado", () => {
  assert.equal(canChangeConversationMode(null, false), false);
  assert.equal(canChangeConversationResolution(null, false), false);
  assert.equal(canComposeManualMessage(null, false), false);
  assert.equal(canSendManualMessage(null, false, "hola"), false);
  assert.equal(canChangeConversationResolution({ channel: "whatsapp" }, true), false);
  assert.equal(canChangeConversationMode({ channel: "whatsapp" }, true), false);
});

test("admin email conversation destination survives login and cannot redirect externally", async()=>{
 const {conversationReturnTo,adminLoginPath}=await import("../src/services/adminReturn.js");
 const destination="/admin/mensajes?channel=instagram&contact=123456789";
 const login=adminLoginPath("/admin/mensajes","?channel=instagram&contact=123456789");
 assert.equal(new URL(login,"https://internal.invalid").searchParams.get("returnTo"),destination);
 assert.equal(conversationReturnTo(destination),destination);
 assert.equal(conversationReturnTo("https://evil.example/admin/mensajes?channel=instagram&contact=123"),null);
 assert.equal(conversationReturnTo("//evil.example/admin/mensajes?channel=instagram&contact=123"),null);
 assert.equal(conversationReturnTo("/admin/mensajes?channel=unknown&contact=123"),null);
 assert.equal(conversationReturnTo("/admin/mensajes?channel=facebook&contact="),null);
 assert.equal(adminLoginPath("/admin/reservas"),"/admin/login");
});
