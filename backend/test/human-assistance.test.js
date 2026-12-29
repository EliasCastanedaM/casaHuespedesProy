import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../src/config/db.js";
import { generateAiReply } from "../src/modules/ai/ai.service.js";
import { buildHotelAssistantPrompt } from "../src/modules/ai/ai.prompt.js";
import { humanReviewReply } from "../src/modules/ai/ai.guest-rules.js";
import { processMetaMessage, getHumanAssistanceContext } from "../src/modules/meta/meta.service.js";
import {
  HUMAN_ASSISTANCE_OFFER, HUMAN_ASSISTANCE_REPLY, SPECIFIC_INQUIRY_REPLY,
  isHumanAssistanceRequest, isSpecificInquiryRequest, reservationChoiceOffer, reservationContinueReply, reservationChoiceAction, isReservationContactRequest,
} from "../src/modules/ai/ai.human-assistance.js";

function fixture(channel) {
  const outbox = [];
  const sent = [];
  const generated = [];
  let handoff = false;
  let nextId = 100;
  const db = { query: async (sql, params) => {
    assert.match(sql, /SELECT EXISTS/);
    assert.deepEqual(params, [channel, "human-test", HUMAN_ASSISTANCE_OFFER]);
    return { rows: [{
      offered: outbox.some((row) => row.content === params[2]),
      awaiting_confirmation: outbox.at(-1)?.content === params[2],
    }] };
  } };
  const incoming = (text, id = ++nextId) => ({
    channel, externalUserId: "human-test", messageId: "contact-" + id,
    text, messageType: "text", timestamp: "1794016800",
  });
  // Construct dependencies anew for each turn, keeping only the durable outbox.
  const dependencies = (id, overrides = {}) => ({
    claim: async () => ({ id }),
    findOutgoing: async (incomingId) => outbox.find((row) => row.in_reply_to_message_id === incomingId),
    humanAssistanceContext: (channel, user) => getHumanAssistanceContext(channel, user, db),
    getHandoff: async () => handoff,
    setHandoff: async (_channel, _user, active) => { handoff = active; },
    loadHistory: async () => [],
    isFirstMetaIncomingMessage: async () => false,
    createOutgoing: async (_message, content, author, incomingId) => {
      const row = { id: outbox.length + 1, content, author, status: "pending", in_reply_to_message_id: incomingId };
      outbox.push(row);
      return row;
    },
    generateReply: async (input) => { generated.push(input.message); return { reply: "Respuesta sobre el hospedaje." }; },
    sendReply: async (_message, reply) => { sent.push(reply); return { messages: [{ id: "accepted-" + sent.length }] }; },
    recordOutgoing: async (_message, outgoing) => ({ ...outgoing, status: "sent" }),
    complete: async () => {}, release: async () => {}, sleep: async () => {},
    ...overrides,
  });
  const turn = async (text) => {
    const id = ++nextId;
    return processMetaMessage(incoming(text, id), dependencies(id));
  };
  return { outbox, sent, generated, incoming, dependencies, turn, handoff: () => handoff };
}

for (const channel of ["whatsapp", "instagram", "facebook"]) {
  test(`${channel}: una solicitud humana activa el modo manual y responde con el mensaje actualizado`, async () => {
    const f = fixture(channel);
    assert.equal((await f.turn("Quiero hablar con una persona")).status, "handoff_requested");
    assert.equal(f.sent[0], HUMAN_ASSISTANCE_REPLY);
    assert.match(f.sent[0], /un asesor/i);
    assert.doesNotMatch(f.sent[0], /en unos minutos/i);
    assert.ok(f.sent[0].includes("+51 901 551 287"));
    assert.equal(f.handoff(), true);
    assert.deepEqual(f.generated, []);
    const sentBefore = f.sent.length;
    assert.equal((await f.turn("Hola")).status, "handoff_active");
    assert.equal(f.sent.length, sentBefore);
  });

  test(`${channel}: la solicitud humana no necesita una confirmación adicional`, async () => {
    const f = fixture(channel);
    await f.turn("Necesito un asesor humano");
    assert.deepEqual(f.sent, [HUMAN_ASSISTANCE_REPLY]);
    assert.equal(f.handoff(), true);
    assert.deepEqual(f.generated, []);
  });

  test(`${channel}: los mensajes posteriores quedan pendientes del asesor`, async () => {
    const f = fixture(channel);
    await f.turn("Quiero hablar con una persona");
    const sentBefore = f.sent.length;
    assert.equal((await f.turn("No, gracias")).status, "handoff_active");
    assert.equal(f.sent.length, sentBefore);
    assert.equal(f.handoff(), true);
  });
}

test("Sí y No fuera de una solicitud humana conservan su significado en la conversación", async () => {
  const f = fixture("whatsapp");
  await f.turn("¿Aceptan mascotas?");
  await f.turn("Sí");
  await f.turn("No");
  assert.equal(f.handoff(), false);
  assert.deepEqual(f.generated, ["¿Aceptan mascotas?", "Sí", "No"]);
});

test("una consulta específica sin tema responde el texto acordado sin tocar la reserva", async (t) => {
  t.mock.method(pool, "query", async () => { throw new Error("No debe consultar ni modificar la reserva"); });
  for (const channel of ["whatsapp", "instagram", "facebook"]) {
    for (const message of ["Quiero hablar de algo específico", "quiero hablar algo especifico", "Quiero hablar de un tema en específico", "Tengo una consulta", "¿Puedo hacerte una pregunta?"]) {
      const result = await generateAiReply({ channel, externalUserId: "specific-test", message });
      assert.equal(result.mode, "specific_inquiry");
      assert.equal(result.reply, SPECIFIC_INQUIRY_REPLY);
    }
  }
  for (const message of ["Quiero hablar de política", "¿Cuánto cuesta una habitación?", "Tengo una consulta sobre mi reserva"]) {
    assert.equal(isSpecificInquiryRequest(message), false);
  }
});

test("la consulta específica no recibe otra bienvenida en el primer turno", async () => {
  const f = fixture("facebook");
  const result = await processMetaMessage(f.incoming("Quiero preguntar algo específico", 99), f.dependencies(99, {
    isFirstMetaIncomingMessage: async () => true,
    generateReply: async (input) => generateAiReply(input),
  }));
  assert.equal(result.status, "replied");
  assert.deepEqual(f.sent, [SPECIFIC_INQUIRY_REPLY]);
});

test("la entrega interrumpida recupera la misma invitación sin convertirla en una segunda solicitud", async () => {
  const f = fixture("whatsapp");
  const incoming = f.incoming("Necesito un asesor humano", 501);
  await assert.rejects(processMetaMessage(incoming, f.dependencies(501, {
    sendReply: async () => { throw new Error("temporal"); },
  })), /temporal/);
  assert.equal(f.outbox.length, 1);
  assert.equal((await processMetaMessage(incoming, f.dependencies(501))).status, "replied_recovered");
  assert.deepEqual(f.sent, [HUMAN_ASSISTANCE_REPLY]);
  assert.equal(f.outbox.length, 1);
  assert.equal(f.handoff(), true);
});

test("una conversación manual ignora nuevos mensajes del huésped hasta que responda el asesor", async () => {
  const f = fixture("whatsapp");
  await f.turn("Necesito un asesor humano");
  const sentBefore = f.sent.length;
  assert.equal((await f.turn("Sí")).status, "handoff_active");
  assert.equal(f.handoff(), true);
  assert.equal(f.sent.length, sentBefore);
  assert.equal(f.outbox.length, 1);
});

test("las instrucciones y la revisión humana usan el contacto aprobado del dueño", () => {
  const prompt = buildHotelAssistantPrompt();
  assert.ok(prompt.includes(HUMAN_ASSISTANCE_OFFER));
  assert.ok(prompt.includes(HUMAN_ASSISTANCE_REPLY));
  assert.match(humanReviewReply("reserva con mascota"), /\+51 901 551 287/);
  assert.equal(isHumanAssistanceRequest("No quiero un asesor humano"), false);
  assert.equal(isHumanAssistanceRequest("No quiero IA, quiero un humano"), true);
  assert.equal(isHumanAssistanceRequest("Quiero hablar algo específico"), false);
  assert.equal(isHumanAssistanceRequest("Pásame el número de Pepe"), true);
  assert.equal(isHumanAssistanceRequest("Necesito ayuda de una persona"), true);
  assert.equal(isHumanAssistanceRequest("Quiero atención humana"), true);
  assert.equal(isHumanAssistanceRequest("Quiero una habitación para 1 persona"), false);
  assert.equal(isHumanAssistanceRequest("Prefiero una habitación para dos personas"), false);
});


test("reservation and availability choice: distinguish advice, explicit consent and ambiguous yes",()=>{
 for(const q of ["quiero reservar","¿Cómo puedo reservar?","Quiero consultar disponibilidad","¿Tienen habitaciones disponibles para mañana?","I want to book","Quero reservar","Je voudrais réserver"])
   assert.equal(isReservationContactRequest(q),true,q);
 for(const q of ["información para hospedarme","¿Cuánto cuesta reservar una Triple?","Quiero reservar un vuelo","No quiero reservar","Necesito fotos","Ya pagué"])
   assert.equal(isReservationContactRequest(q),false,q);
 const history=[{author:"assistant",content:reservationChoiceOffer()}];
 for(const q of ["2","opción 2","asesor personal","Quiero un asesor personal"])assert.equal(reservationChoiceAction(q,history),"human",q);
 for(const q of ["1","opción 1","Seguir con el asistente virtual","Prefiero continuar contigo"])assert.equal(reservationChoiceAction(q,history),"ai",q);
 for(const q of ["sí","sí quiero","ok"])assert.equal(reservationChoiceAction(q,history),"clarify",q);
 assert.equal(reservationChoiceAction("2",[]),null);
 assert.equal(reservationChoiceAction("2",[...history,{author:"admin",content:"Hola"}]),null);
 assert.equal(reservationChoiceAction("¿Cuánto cuesta una Triple?",history),null);
 for(const lang of ["en","pt","fr"])assert.equal(reservationChoiceAction("2",[{author:"assistant",content:reservationChoiceOffer(lang)}],lang),"human");
});

test("three Meta channels offer a choice, notify once on human selection, and then stop",async()=>{
 const saved=process.env.CHP_CONSULTATION_ONLY;
 process.env.CHP_CONSULTATION_ONLY="true";
 try{
  for(const channel of ["whatsapp","instagram","facebook"]){
   const f=fixture(channel), alerts=[];
   let i=600;
   const turn=(message)=>processMetaMessage(f.incoming(message,++i),f.dependencies(i,{
     loadHistory:async()=>f.outbox.map(o=>({author:"assistant",content:o.content})),
     notifyHumanAssistance:async(message,id)=>alerts.push(id)
   }));
   assert.equal((await turn("Quiero reservar")).status,"replied");
   assert.equal(f.sent.at(-1),reservationChoiceOffer());
   assert.equal(f.handoff(),false);
   assert.equal(alerts.length,0);
   assert.equal((await turn("Sí")).status,"replied");
   assert.equal(f.sent.at(-1),reservationChoiceOffer());
   assert.equal(alerts.length,0);
   assert.equal((await turn("1")).status,"replied");
   assert.equal(f.sent.at(-1),reservationContinueReply());
   assert.equal(f.handoff(),false);
   await turn("¿Cuánto cuesta la Triple?");
   assert.ok(f.generated.includes("¿Cuánto cuesta la Triple?"));
   await turn("Quiero consultar disponibilidad");
   assert.equal((await turn("2")).status,"handoff_requested");
   assert.equal(f.sent.at(-1),HUMAN_ASSISTANCE_REPLY);
   assert.equal(alerts.length,1);
   assert.equal(f.handoff(),true);
   assert.equal((await turn("Quiero reservar")).status,"handoff_active");
   assert.equal(alerts.length,1);
  }
 }finally{if(saved===undefined)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=saved;}
});

test("selección coloquial de asesor y consultas de disponibilidad",()=>{
  for(const q of ["Con un asesor por favor","mejor con una persona","con una asesora porfa"])
    assert.equal(isHumanAssistanceRequest(q),true,q);
  for(const q of ["no quiero un asesor","prefiero seguir con el asesor virtual","una habitación para una persona"])
    assert.equal(isHumanAssistanceRequest(q),false,q);
  for(const q of ["Hola, tendrá habitación para 3 personas el día 31 al 01 por favor",
    "Hay habitación disponible","Me podría decir si tiene disponibilidad para mañana",
    "Quisiera saber si tienen habitación para el 31","quiero disponibilidad","tienes habitaciones disponibles para el 31"])
    assert.equal(isReservationContactRequest(q),true,q);
});

test("un caso especial activa una sola derivación y conserva el modo manual",async()=>{
  const prev=process.env.CHP_CONSULTATION_ONLY;
  process.env.CHP_CONSULTATION_ONLY="true";
  try {
    for(const channel of ["whatsapp","instagram","facebook"]){
      const f=fixture(channel), alerts=[];
      const send=(text,id)=>processMetaMessage(f.incoming(text,id),f.dependencies(id,{
        loadPolicies:async()=>({grupos_8:{review_status:"verified",config:{max_regular_nights:3}}}),
        notifyHumanAssistance:async(_,incomingId)=>alerts.push(incomingId)
      }));
      assert.equal((await send("Quiero reservar por 4 noches",901)).status,"handoff_requested");
      assert.match(f.sent[0],/propuesta personalizada/);
      assert.doesNotMatch(f.sent[0],/S\/|disponibilidad/);
      assert.equal((await send("Hola",902)).status,"handoff_active");
      assert.deepEqual(alerts,[901]);
      assert.deepEqual(f.generated,[]);
    }
  } finally { if(prev===undefined)delete process.env.CHP_CONSULTATION_ONLY;else process.env.CHP_CONSULTATION_ONLY=prev; }
});
