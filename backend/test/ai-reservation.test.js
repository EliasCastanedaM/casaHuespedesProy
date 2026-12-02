import './helpers/booking-fixture-clock.js';
import test from "node:test";
import assert from "node:assert/strict";
import {
  handleGlobalReservationTurn,
  formatGlobalHandoffSummary,
  prepareGlobalReservation,
} from "../src/modules/ai/ai.reservation.js";

function turn(message, context = {}, now = new Date('2026-11-15T12:00:00Z'), extra = {}) {
  return handleGlobalReservationTurn({ message, context, now, channel: "whatsapp", ...extra });
}

function reviewContext(offer) {
  const consent=turn("Sí quiero",offer.context);
  assert.equal(consent.action,"request_staff_review");
  return {...consent.context,whatsapp_mvp:{...consent.context.whatsapp_mvp,state:"handoff",guest_reservation_consent:{confirmed:true,source:"explicit_offer_reply"}}};
}

test("MVP pregunta solamente los datos pendientes antes de pasar al equipo", () => {
  const start = turn("Hola, quiero reservar");
  assert.equal(start.mode, "global_reservation_collecting");
  assert.match(start.reply, /fechas de entrada y salida/);
  const dates = turn("Del 20/11/2026 al 22/11/2026", start.context);
  assert.match(dates.reply, /Cuántas personas|Cuántas|Cu[aá]ntas personas/);
  const guests = turn("Somos 2 adultos y 1 niño", dates.context);
  assert.match(guests.reply, /edades/i);
  const ages = turn("6", guests.context);
  assert.match(ages.reply, /mascotas/i);
  const done = turn("No", ages.context);
  assert.equal(done.mode, "reservation_offer");
  assert.match(done.reply, /Quieres reservar/);
  assert.deepEqual(done.context.whatsapp_mvp.child_ages, [6]);
  assert.equal(done.context.whatsapp_mvp.total_guests, 3);
  assert.equal(done.context.whatsapp_mvp.pets, 0);
  assert.equal(done.context.whatsapp_mvp.state, "quoted");
  const summary = formatGlobalHandoffSummary(done.context.whatsapp_mvp);
  assert.match(summary, /20\/11\/2026/);
  assert.match(summary, /22\/11\/2026/);
  assert.match(summary, /todavía no existe reserva/);
});

test("una reserva con nuevas fechas no hereda datos de una consulta anterior", () => {
  const info = turn("Somos 2 adultos y queremos una doble");
  assert.equal(info.handled, false);
  assert.equal(info.context.whatsapp_mvp.state, "browsing");
  const booking = turn("Quiero reservar del 20/11/2026 al 22/11/2026 sin mascotas y sin niños", info.context);
  assert.equal(booking.mode, "global_reservation_collecting");
  assert.equal(booking.context.whatsapp_mvp.category_slug, undefined);
  assert.equal(booking.context.whatsapp_mvp.adults, undefined);
  assert.match(booking.reply, /Cuántas personas|Cu[aá]ntas personas/);
});

test("corrige cantidad y edades de niños en una cotización sin repetir la pregunta", () => {
  const context = { whatsapp_mvp: {
    state: "quoted", intent_id: "current", check_in: "2026-11-25", check_out: "2026-11-28",
    adults: 2, children: 1, child_ages: [4], pets: 0, total_guests: 3,
  } };
  for (const message of [
    "disculpe eran dos niños 1 de 4 y el otro de 7",
    "disculpe eran dos niños uno de cuatro y el otro de siete",
  ]) {
    const result = turn(message, context);
    assert.equal(result.action, "calculate_quote", message);
    assert.deepEqual(result.context.whatsapp_mvp.child_ages, [4, 7]);
    assert.equal(result.context.whatsapp_mvp.children, 2);
    assert.equal(result.context.whatsapp_mvp.total_guests, 4);
    assert.equal(result.context.whatsapp_mvp.adults, 2);
    assert.equal(result.context.whatsapp_mvp.pets, 0);
    assert.equal(result.context.whatsapp_mvp.intent_id, "current");
  }
});

test("interpreta uno y otro como referencias a los niños al pedir edades", () => {
  const context = { whatsapp_mvp: {
    state: "collecting", awaiting: "ages", check_in: "2026-11-25", check_out: "2026-11-28",
    adults: 2, children: 2, child_ages: [4], pets: 0,
  } };
  for (const message of ["1 tiene 4 y el otro 7", "uno tiene 4 años y el otro tiene 7 años"]) {
    const result = turn(message, context);
    assert.deepEqual(result.context.whatsapp_mvp.child_ages, [4, 7]);
    assert.doesNotMatch(result.reply || "", /Qué edades/i);
  }
  for (const message of ["uno de 4", "uno de 4 y el otro de 70"]) {
    const result = turn(message, context);
    assert.match(result.reply, /Qué edades/i);
  }
});

test("menú opcional no obliga a elegir ni elimina contexto", () => {
  const info = turn("Quiero reservar");
  const menu = turn("¿Qué opciones hay en el menú?", info.context);
  assert.equal(menu.mode, "global_reservation_menu");
  assert.match(menu.reply, /Habitaciones y tarifas/);
  assert.deepEqual(menu.context, info.context);
});

test("reserva en inglés recoge datos y deriva en su idioma", () => {
  const start = turn("I want to book a room");
  assert.match(start.reply, /check-in and check-out/i);
  const details = turn("20/11/2026 to 22/11/2026, 2 adults, no pets, no children", start.context);
  assert.equal(details.mode, "reservation_offer");
  assert.match(details.reply, /Would you like to reserve/);
});

test("el MVP no ofrece pago ni registra reserva antes de la aprobación humana", () => {
  const result = turn("Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos sin mascotas y sin niños");
  assert.equal(result.mode, "reservation_offer");
  assert.match(result.reply, /Quieres reservar/);
  assert.doesNotMatch(result.reply, /Pagar en el establecimiento|Pagar ahora|enlace de Culqi/i);
  assert.equal(result.context.whatsapp_mvp.state, "quoted");
});

test("reserva con niños sin edad pregunta antes de escalar", () => {
  const result = turn("Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos y 1 niño sin mascotas");
  assert.equal(result.mode, "global_reservation_collecting");
  assert.match(result.reply, /edades/i);
});


test("nunca supone que dos adultos implica ausencia de niños", () => {
  const start = turn("Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos sin mascotas");
  assert.equal(start.mode, "global_reservation_collecting");
  assert.match(start.reply, /Viajan niños/i);
  const done = turn("No", start.context);
  assert.equal(done.mode, "reservation_offer");
  assert.equal(done.context.whatsapp_mvp.children, 0);
});

test("reconoce parejas en lenguaje natural y pregunta solo si viajan niños", () => {
  const start = turn("Quiero reservar del 25 al 28 de noviembre");
  assert.match(start.reply, /Por ejemplo: 2 adultos y un niño de 3 años/);
  for (const message of ["yo y mi pareja", "mi pareja y yo", "mi esposa y yo", "yo y mi esposo", "somos una pareja", "viajo con mi novia"]) {
    const result = turn(message, start.context);
    assert.equal(result.context.whatsapp_mvp.adults, 2, message);
    assert.equal(result.context.whatsapp_mvp.children, undefined);
    assert.match(result.reply, /Viajan niños/);
    assert.doesNotMatch(result.reply, /Cuántas personas/);
  }
});

test("una pareja puede informar edades y mascotas sin repetir los adultos", () => {
  const start = turn("Quiero reservar del 25 al 28 de noviembre");
  const result = turn("yo y mi pareja y un niño de 3 años, sin mascotas", start.context);
  assert.equal(result.context.whatsapp_mvp.adults, 2);
  assert.equal(result.context.whatsapp_mvp.children, 1);
  assert.deepEqual(result.context.whatsapp_mvp.child_ages, [3]);
  assert.equal(result.context.whatsapp_mvp.total_guests, 3);
  assert.equal(result.context.whatsapp_mvp.pets, 0);
  const numeric = turn("2 adultos y y un niño de 3 años", start.context);
  assert.equal(numeric.context.whatsapp_mvp.adults, 2);
  assert.deepEqual(numeric.context.whatsapp_mvp.child_ages, [3]);
  for (const message of ["mi pareja", "no somos una pareja", "yo y mi pareja y mis amigos"]) {
    const ambiguous = turn(message, start.context);
    assert.equal(ambiguous.context.whatsapp_mvp.adults, undefined, message);
  }
});

test("un mensaje autónomo sobre el menú no inicia reserva", () => {
  const menu = turn("¿Qué opciones hay en el menú?");
  assert.equal(menu.mode, "global_reservation_menu");
  assert.equal(menu.context.whatsapp_mvp, undefined);
});


test("una consulta de información no reinicia una reserva en curso", () => {
  const progress = turn("Quiero reservar");
  const info = turn("¿Cuáles son las tarifas?", progress.context);
  assert.equal(info.handled, false);
  assert.deepEqual(info.context, progress.context);
  const resumed = turn("20/11/2026 al 22/11/2026", info.context);
  assert.equal(resumed.mode, "global_reservation_collecting");
  assert.match(resumed.reply, /personas/i);
});


test("reconoce números escritos con palabras y conserva el contexto de la reserva", () => {
  const now = new Date("2026-10-30T15:00:00.000Z");
  const start = turn("Me podría ayudar a reservar por favor", {}, now);
  const dates = turn("Fecha: 8/12 Salida: 10/12", start.context, now);
  assert.equal(dates.context.whatsapp_mvp.check_in, "2026-12-08");
  assert.equal(dates.context.whatsapp_mvp.check_out, "2026-12-10");
  const guests = turn("Dos adultos, sin niños", dates.context, now);
  assert.equal(guests.context.whatsapp_mvp.adults, 2);
  assert.equal(guests.context.whatsapp_mvp.children, 0);
  assert.equal(guests.context.whatsapp_mvp.total_guests, 2);
  assert.match(guests.reply, /mascotas/i);
  const done = turn("No llevamos mascotas", guests.context, now);
  assert.equal(done.mode, "reservation_offer");
  assert.equal(done.context.whatsapp_mvp.pets, 0);
  const summary = formatGlobalHandoffSummary(done.context.whatsapp_mvp);
  assert.match(summary, /Adultos: 2/);
  assert.match(summary, /Niños: 0/);
  assert.match(summary, /Huéspedes totales: 2/);
});

test("interpreta respuestas cortas, edades con años y preguntas con número escrito", () => {
  const now = new Date("2026-10-30T15:00:00.000Z");
  const start = turn("Quiero reservar", {}, now);
  const dates = turn("20/11/2026 al 22/11/2026", start.context, now);
  const guests = turn("Somos dos adultos y dos niños", dates.context, now);
  assert.match(guests.reply, /edades/i);
  const ages = turn("5 años y 7 años", guests.context, now);
  assert.deepEqual(ages.context.whatsapp_mvp.child_ages, [5, 7]);
  assert.match(ages.reply, /mascotas/i);
  const done = turn("No.", ages.context, now);
  assert.equal(done.mode, "reservation_offer");
  assert.equal(done.context.whatsapp_mvp.total_guests, 4);
});

test("infiere el año siguiente para fechas sin año y acepta 'dos adultos?' como respuesta", () => {
  const now = new Date("2026-10-30T15:00:00.000Z");
  const start = turn("Quiero reservar", {}, now);
  const dates = turn("8/1 al 10/1", start.context, now);
  assert.equal(dates.context.whatsapp_mvp.check_in, "2027-01-08");
  assert.equal(dates.context.whatsapp_mvp.check_out, "2027-01-10");
  const guests = turn("Dos adultos?", dates.context, now);
  assert.equal(guests.context.whatsapp_mvp.adults, 2);
  assert.match(guests.reply, /niños/i);
  const noChildren = turn("No hay niños", guests.context, now);
  assert.equal(noChildren.context.whatsapp_mvp.children, 0);
  assert.match(noChildren.reply, /mascotas/i);
});


test("normaliza fechas sin año que ya estaban guardadas en el contexto", () => {
  const now = new Date("2026-10-30T15:00:00.000Z");
  const context = {
    state: "whatsapp_mvp",
    whatsapp_mvp: {
      state: "collecting",
      awaiting: "guests",
      check_in: "10/12",
      check_out: "12/12",
      children: 0,
      child_ages: [],
      language: "es"
    }
  };
  const result = turn("Dos adultos", context, now);
  assert.equal(result.context.whatsapp_mvp.check_in, "2026-12-10");
  assert.equal(result.context.whatsapp_mvp.check_out, "2026-12-12");
  assert.equal(result.context.whatsapp_mvp.adults, 2);
  assert.match(result.reply, /mascotas/i);
});

test("reconoce negaciones naturales de mascotas con tampoco y futuro", () => {
  const now = new Date("2026-10-30T15:00:00.000Z");
  for (const answer of [
    "Perfecto, y tampoco llevamos mascotas.",
    "No llevaremos mascotas.",
    "No traemos mascotas.",
  ]) {
    const start = turn("Quiero reservar del 8/12 al 10/12 para dos adultos sin niños", {}, now);
    assert.match(start.reply, /mascotas/i);
    const done = turn(answer, start.context, now);
    assert.equal(done.mode, "reservation_offer", answer);
    assert.equal(done.context.whatsapp_mvp.pets, 0, answer);
  }
});

test("actualiza una corrección después de derivar y responde el total de huéspedes", () => {
  const context = {
    state: "whatsapp_mvp",
    whatsapp_mvp: {
      state: "handoff",
      language: "es",
      check_in: "2026-12-08",
      check_out: "2026-12-10",
      adults: 2,
      children: 0,
      child_ages: [],
      pets: 0,
      total_guests: 2,
    },
  };
  const correction = turn("En realidad, somos dos adultos y mi mamá.", context);
  assert.equal(correction.mode, "global_reservation_handoff_update");
  assert.equal(correction.context.whatsapp_mvp.adults, 3);
  assert.equal(correction.context.whatsapp_mvp.total_guests, 3);
  assert.match(correction.reply, /3 huéspedes en total/);

  const summary = turn("¿Entonces cuántas personas serían en total?", correction.context);
  assert.equal(summary.mode, "global_reservation_summary");
  assert.match(summary.reply, /3 huéspedes en total/);

  const information = turn("¿Puedo llegar un poco antes del horario habitual?", correction.context);
  assert.equal(information.handled, false);
  assert.deepEqual(information.context, correction.context);
});


test("la recomendación elige la categoría de menor capacidad que admite al grupo", () => {
  const categories = [
    { slug: "familiar", name: "Familiar 1", capacity: 5, price_per_night: 250 },
    { slug: "triple", name: "Triple", capacity: 3, price_per_night: 210 },
    { slug: "matrimonial", name: "Matrimonial", capacity: 2, price_per_night: 120 },
  ];
  const start = turn(
    "Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos y 1 niño sin mascotas",
    {},
    new Date("2026-10-30T15:00:00.000Z"),
    { categories }
  );
  const done = turn("6 años", start.context, new Date("2026-10-30T15:00:00.000Z"), { categories });
  const handoff = done;
  assert.equal(handoff.context.whatsapp_mvp.recommended_category.slug, "triple");
  assert.match(handoff.reply, /Triple/);
  const summary = formatGlobalHandoffSummary(handoff.context.whatsapp_mvp);
  assert.match(summary, /S\/ 20 por niño y por noche/);
});

test("la aprobación humana habilita datos del huésped y dos métodos de pago", () => {
  const request = turn(
    "Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos sin niños y sin mascotas"
  );
  const approved = prepareGlobalReservation({ channel: "whatsapp",
    context: reviewContext(request),
    category: { slug: "matrimonial", name: "Matrimonial Estándar", capacity: 2, price_per_night: 120 },
    totalAmount: 240,
    externalUserId: "51987654321",
  });
  assert.equal(approved.context.whatsapp_mvp.state, "awaiting_customer_name");
  assert.ok(approved.reply.includes("S/ 240.00"));

  const name = turn("Ana Torres", approved.context, new Date(), { externalUserId: "51987654321" });
  assert.equal(name.context.whatsapp_mvp.customer_name, "Ana Torres");
  assert.match(name.reply, /correo electrónico/i);

  const email = turn("ana@example.com", name.context, new Date(), { externalUserId: "51987654321" });
  assert.equal(email.context.whatsapp_mvp.customer_email, "ana@example.com");
  assert.match(email.reply, /Pagar en el establecimiento/);
  assert.match(email.reply, /Pagar ahora/);

  const onSite = turn("1", email.context, new Date(), { externalUserId: "51987654321" });
  assert.equal(onSite.action, "create_booking");
  assert.equal(onSite.paymentMethod, "pay_at_property");
  assert.equal(onSite.context.whatsapp_mvp.state, "creating_booking");

  const online = turn("2", email.context, new Date(), { externalUserId: "51987654321" });
  assert.equal(online.action, "create_booking");
  assert.equal(online.paymentMethod, "culqi_link");
});

test("si WhatsApp no entrega un teléfono numérico, el asesor lo solicita", () => {
  const request = turn(
    "Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos sin niños y sin mascotas"
  );
  const approved = prepareGlobalReservation({ channel: "whatsapp",
    context: reviewContext(request),
    category: { slug: "matrimonial", name: "Matrimonial Estándar", capacity: 2, price_per_night: 120 },
    totalAmount: 240,
    externalUserId: "bsuid-example",
  });
  const name = turn("Ana Torres", approved.context, new Date(), { externalUserId: "bsuid-example" });
  assert.equal(name.context.whatsapp_mvp.state, "awaiting_customer_phone");
  const phone = turn("+51 987 654 321", name.context, new Date(), { externalUserId: "bsuid-example" });
  assert.equal(phone.context.whatsapp_mvp.customer_phone, "51987654321");
  assert.match(phone.reply, /correo electrónico/i);
});

test("una modificación posterior a la aprobación invalida la validación y devuelve el caso al equipo", () => {
  const request = turn(
    "Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos sin niños y sin mascotas"
  );
  const approved = prepareGlobalReservation({ channel: "whatsapp",
    context: reviewContext(request),
    category: { slug: "matrimonial", name: "Matrimonial Estándar", capacity: 2, price_per_night: 120 },
    totalAmount: 240,
    externalUserId: "51987654321",
  });
  const changed = turn("Del 21/11/2026 al 23/11/2026", approved.context, new Date(), { externalUserId: "51987654321" });
  assert.equal(changed.mode, "human_review_required");
  assert.equal(changed.context.whatsapp_mvp.state, "handoff");
  assert.equal(changed.context.whatsapp_mvp.staff_confirmation, undefined);
});

test("los grupos de 8 o más no pueden usar el registro automático de una sola habitación", () => {
  const collecting = turn(
    "Quiero reservar del 20/11/2026 al 22/11/2026 para 8 adultos sin niños y sin mascotas"
  );
  assert.equal(collecting.context.whatsapp_mvp.awaiting, "group_distribution");
  const request = turn("Sin preferencia", collecting.context);
  assert.equal(request.mode, "commercial_review_offer");
  assert.match(request.reply, /distribución y cotización/);
  assert.throws(() => prepareGlobalReservation({ channel: "whatsapp",
    context: reviewContext(request),
    category: { slug: "familiar", name: "Familiar 1", capacity: 5, price_per_night: 250 },
    totalAmount: 1000,
    externalUserId: "51987654321",
  }), /gestión manual/);
});

test("un aviso de pago genera una acción de reporte solo para una reserva Culqi", () => {
  const context = {
    state: "whatsapp_mvp",
    whatsapp_mvp: {
      state: "booked",
      language: "es",
      intent_id: "22222222-2222-4222-8222-222222222222",
      payment_method: "culqi_link",
    },
  };
  const reported = turn("Ya pagué", context);
  assert.equal(reported.action, "report_payment");
  const onSiteContext = {
    state: "whatsapp_mvp",
    whatsapp_mvp: { ...context.whatsapp_mvp, payment_method: "pay_at_property" },
  };
  const onSite = turn("Ya pagué", onSiteContext);
  assert.equal(onSite.action, undefined);
  assert.match(onSite.reply, /pago quedó pendiente/i);
});


test("grupos que superan la capacidad máxima actual también requieren varias habitaciones", () => {
  const categories = [
    { slug: "familiar", name: "Familiar 1", capacity: 5, price_per_night: 250 },
    { slug: "triple", name: "Triple", capacity: 3, price_per_night: 210 },
  ];
  const result = turn(
    "Quiero reservar del 20/11/2026 al 22/11/2026 para 6 adultos sin niños y sin mascotas",
    {},
    new Date("2026-10-30T15:00:00.000Z"),
    { categories }
  );
  assert.equal(result.context.whatsapp_mvp.max_single_room_capacity, 5);
  assert.match(result.reply, /más de un cuarto|varias habitaciones/i);
  assert.throws(() => prepareGlobalReservation({ channel: "whatsapp",
    context: reviewContext(result),
    category: { slug: "familiar", name: "Familiar 1", capacity: 5, price_per_night: 250 },
    totalAmount: 500,
    externalUserId: "51987654321",
  }), /varias habitaciones/);
});

test("una pregunta sobre pagar en el establecimiento no se interpreta como elección", () => {
  const context = {
    state: "whatsapp_mvp",
    whatsapp_mvp: {
      state: "awaiting_payment_choice",
      language: "es",
      staff_confirmation: { total_amount: 240 },
      customer_name: "Ana Torres",
      customer_email: "ana@example.com",
      customer_phone: "51987654321",
    },
  };
  const result = turn("¿Qué pasa si pago en el establecimiento?", context);
  assert.equal(result.handled, false);
  assert.equal(result.action, undefined);
  assert.equal(result.context, context);
});


test("la aprobación humana exige autorizar mascotas y verificar camas para niños de 0 a 4 años", () => {
  const request = turn(
    "Quiero reservar del 20/11/2026 al 22/11/2026 para 2 adultos, 1 niño de 3 años y 1 mascota"
  );
  assert.equal(request.context.whatsapp_mvp.state, "quoted");
  const base = {
    context: reviewContext(request),
    category: { slug: "triple", name: "Triple", capacity: 3, price_per_night: 210 },
    totalAmount: 500,
    externalUserId: "51987654321",
  };
  assert.throws(() => prepareGlobalReservation(base), /autorización previa/);
  assert.throws(() => prepareGlobalReservation({ channel: "whatsapp",
    ...base,
    petAuthorized: true,
  }), /camas disponibles/);
  const approved = prepareGlobalReservation({ channel: "whatsapp",
    ...base,
    petAuthorized: true,
    childBedAvailabilityConfirmed: true,
  });
  assert.equal(approved.context.whatsapp_mvp.staff_confirmation.pet_authorized, true);
  assert.equal(approved.context.whatsapp_mvp.staff_confirmation.child_bed_availability_confirmed, true);
});


test("fechas en palabras sustituyen datos antiguos sin repetir la categoría", () => {
  const now = new Date("2026-10-30T18:00:00Z");
  const context = {
    state: "whatsapp_mvp",
    whatsapp_mvp: {
      state: "handoff",
      language: "es",
      check_in: "2026-12-08",
      check_out: "2026-12-10",
      adults: 2, children: 0, child_ages: [], pets: 0, total_guests: 2,
      category_slug: "matrimonial",
    },
  };
  const changed = turn(
    "Quiero ingresar el 20 de noviembre de 2026 y salir el 22 de noviembre de 2026.",
    context, now
  );
  assert.equal(changed.mode, "global_reservation_handoff_update");
  assert.equal(changed.context.whatsapp_mvp.check_in, "2026-11-20");
  assert.equal(changed.context.whatsapp_mvp.check_out, "2026-11-22");
  assert.equal(changed.context.whatsapp_mvp.category_slug, "matrimonial");
  assert.match(changed.reply, /20\/11\/2026/);
});

test("reconoce fechas en palabras y un rango con mes compartido", () => {
  const now = new Date("2026-10-30T18:00:00Z");
  for (const message of [
    "Quiero reservar del 20 al 22 de noviembre de 2026.",
    "Quiero reservar del 20 al 22 de noviembre.",
    "Book from 20 November 2026 to 22 November 2026.",
    "Reserva de 20 de novembro de 2026 a 22 de novembro de 2026.",
    "Réserver du 20 novembre 2026 au 22 novembre 2026.",
  ]) {
    const result = turn(message, {}, now);
    assert.equal(result.context.whatsapp_mvp.check_in, "2026-11-20", message);
    assert.equal(result.context.whatsapp_mvp.check_out, "2026-11-22", message);
  }
});

test("permite corregir solamente la llegada o la salida en un borrador existente", () => {
  const now = new Date("2026-10-30T18:00:00Z");
  const start = turn("Quiero reservar del 20 al 22 de noviembre de 2026", {}, now);
  const checkOut = turn("Cambia mi salida al 23 de noviembre de 2026", start.context, now);
  assert.equal(checkOut.context.whatsapp_mvp.check_in, "2026-11-20");
  assert.equal(checkOut.context.whatsapp_mvp.check_out, "2026-11-23");
  const checkIn = turn("Mi llegada es el 21 de noviembre de 2026", checkOut.context, now);
  assert.equal(checkIn.context.whatsapp_mvp.check_in, "2026-11-21");
  assert.equal(checkIn.context.whatsapp_mvp.check_out, "2026-11-23");
});

test("una preferencia de pago antes de aprobación no crea reservas ni valida cobros", () => {
  const context = {
    state: "whatsapp_mvp",
    whatsapp_mvp: {
      state: "handoff", check_in: "2026-11-20", check_out: "2026-11-22",
      adults: 2, children: 0, pets: 0, total_guests: 2, category_slug: "matrimonial",
    },
  };
  const result = turn("Prefiero pagar en el establecimiento", context);
  assert.equal(result.mode, "global_reservation_handoff_update");
  assert.equal(result.action, undefined);
  assert.equal(result.context.whatsapp_mvp.preferred_payment_method, "pay_at_property");
  assert.equal(result.context.whatsapp_mvp.payment_method, undefined);
  assert.match(result.reply, /pendiente|aprobaci[oó]n/i);
});


test("una nueva reserva explícita pide datos nuevos desde cualquier estado sin heredar la anterior",()=>{
  for(const state of ["collecting","quoted","handoff","awaiting_customer_name","awaiting_customer_email","awaiting_payment_choice","booked","confirmed","payment_reported"]){
    const previous={state:"whatsapp_mvp",whatsapp_mvp:{
      state,intent_id:"previous-intent",language:"es",check_in:"2026-11-20",check_out:"2026-11-22",
      adults:2,children:0,child_ages:[],pets:0,total_guests:2,category_slug:"matrimonial-ejecutiva",
      room_preferences:{view:"sea",near_window:true},preferences:"vista al mar; cerca de una ventana",
      price_preference:"lower",max_nightly_budget:150,customer_name:"Cliente Anterior",customer_email:"old@example.com",customer_phone:"51999999999",
      pricing_quote:{total_amount:280},staff_confirmation:{confirmed:true},booking:{id:7},payment_method:"culqi_link",
    }};
    const snapshot=structuredClone(previous);
    const result=turn("Quiero hacer una nueva reserva",previous);
    assert.equal(result.mode,"global_reservation_collecting",state);
    assert.match(result.reply,/fechas de entrada y salida/);
    assert.doesNotMatch(result.reply,/140|280|Ejecutiva|confirmación para esas fechas/);
    const next=result.context.whatsapp_mvp;
    assert.notEqual(next.intent_id,"previous-intent");
    for(const key of ["check_in","check_out","adults","children","child_ages","pets","total_guests","category_slug","room_preferences","preferences","price_preference","max_nightly_budget","customer_name","customer_email","customer_phone","pricing_quote","staff_confirmation","booking","payment_method"])assert.equal(next[key],undefined,state+":"+key);
    assert.deepEqual(previous,snapshot,"no debe mutar el contexto anterior");
  }
});

test("otra reserva usa los datos aportados en ese mensaje y pregunta solo los que faltan",()=>{
  const old={whatsapp_mvp:{state:"quoted",intent_id:"old",check_in:"2026-11-20",check_out:"2026-11-22",adults:2,children:0,pets:0,room_preferences:{view:"sea"}}};
  const result=turn("Quiero otra reserva del 25/11/2026 al 27/11/2026 para cuatro adultos",old);
  const next=result.context.whatsapp_mvp;
  assert.equal(next.check_in,"2026-11-25");
  assert.equal(next.check_out,"2026-11-27");
  assert.equal(next.adults,4);
  assert.equal(next.children,undefined);
  assert.equal(next.pets,undefined);
  assert.equal(next.room_preferences,undefined);
  assert.match(result.reply,/Viajan niños/);
});

test("una reserva con nuevas fechas no reutiliza ocupantes de una conversación anterior",()=>{
  const previous={whatsapp_mvp:{
    state:"quoted", intent_id:"old", check_in:"2026-11-20", check_out:"2026-11-22",
    adults:2, children:2, child_ages:[2,8], pets:0, total_guests:4,
    category_slug:"doble", pricing_quote:{total_amount:480},
  }};
  const result=turn("Quiero reservar del 25 al 28 de noviembre",previous);
  const next=result.context.whatsapp_mvp;
  assert.equal(next.check_in,"2026-11-25");
  assert.equal(next.check_out,"2026-11-28");
  assert.equal(next.adults,undefined);
  assert.equal(next.children,undefined);
  assert.equal(next.child_ages,undefined);
  assert.equal(next.pets,undefined);
  assert.equal(next.total_guests,undefined);
  assert.equal(next.pricing_quote,undefined);
  assert.match(result.reply,/adultos|personas|viajan/i);
});

test("saludo, corrección y negación de nueva reserva conservan la solicitud vigente",()=>{
  const context={whatsapp_mvp:{state:"quoted",intent_id:"ongoing",check_in:"2026-11-20",check_out:"2026-11-22",adults:2,children:0,pets:0,total_guests:2,child_ages:[]}};
  for(const message of ["Hola","No quiero una nueva reserva","No es una nueva reserva","Quiero cambiar las fechas de mi nueva reserva","Quiero cancelar otra reserva" ,"I want to cancel another booking"]){
    const result=turn(message,context);
    assert.equal(result.context.whatsapp_mvp.intent_id,"ongoing",message);
    assert.equal(result.context.whatsapp_mvp.check_in,"2026-11-20",message);
  }
  const corrected=turn("Ahora somos tres adultos",context);
  assert.equal(corrected.context.whatsapp_mvp.intent_id,"ongoing");
  assert.equal(corrected.context.whatsapp_mvp.adults,3);
});

test("quiero reservar inicia una solicitud limpia y no confirma la oferta anterior",()=>{
  const context={whatsapp_mvp:{state:"quoted",intent_id:"ongoing",check_in:"2026-11-20",check_out:"2026-11-22",adults:2,children:0,pets:0,total_guests:2,child_ages:[]}};
  const result=turn("Quiero reservar",context);
  assert.notEqual(result.context.whatsapp_mvp.intent_id,"ongoing");
});

test("nuevo pedido de reserva inicia un contexto limpio en inglés, portugués y francés",()=>{
  for(const message of ["I want to make a new booking","Quero fazer uma nova reserva","Je voudrais faire une nouvelle réservation"]){
    const result=turn(message,{whatsapp_mvp:{state:"quoted",intent_id:"old",check_in:"2026-11-20",adults:2}});
    assert.equal(result.mode,"global_reservation_collecting",message);
    assert.equal(result.context.whatsapp_mvp.check_in,undefined);
    assert.notEqual(result.context.whatsapp_mvp.intent_id,"old");
  }
});

test("una petición nueva con fechas relativas tampoco hereda el grupo anterior", () => {
  const previous = { whatsapp_mvp: { state: "quoted", intent_id: "old", check_in: "2026-11-20", check_out: "2026-11-22", adults: 2, children: 0, pets: 0, child_ages: [], pricing_quote: { total_amount: 120 } } };
  for (const message of ["quiero reservar para mañana y el dia siguiente", "Quiero reservar para el próximo fin de semana", "Quisiera reservar para Navidad", "I want to book for tomorrow", "Quero reservar para amanhã"]) {
    const result = turn(message, previous);
    assert.notEqual(result.context.whatsapp_mvp.intent_id, "old", message);
    for (const key of ["adults", "children", "pets", "child_ages", "pricing_quote"]) assert.equal(result.context.whatsapp_mvp[key], undefined, message + ":" + key);
    assert.doesNotMatch(result.reply, /S\//);
  }
  const continued = turn("Quiero continuar con mi reserva para mañana", previous);
  assert.equal(continued.context.whatsapp_mvp.intent_id, "old");
});

