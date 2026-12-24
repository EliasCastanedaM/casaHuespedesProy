import { processInterestEmails, processHumanAssistanceEmails } from "./modules/availabilityInterest/interest.service.js";
// Importamos la aplicación principal de Express
import app from "./app.js";

// Importamos las variables de entorno centralizadas
import { env } from "./config/env.js";

// Importamos la función que prueba la conexión a la base de datos
import { testDatabaseConnection } from "./config/db.js";
import { pool } from "./config/db.js";
import { validateProductionConfig } from "./config/validateConfig.js";
import { recoverPendingMessages } from "./modules/meta/meta.controller.js";
import { deliverPendingBookingAlerts } from "./services/booking-alerts.service.js";
import { processMetaTemplateReview } from "./services/booking-template-review.service.js";
import { processNextQaRun } from './modules/ai/ai.qa-worker.js';

// Render asigna automáticamente el puerto mediante process.env.PORT.
// En local usará env.port o 4000.
const PORT = process.env.PORT || env.port || 4000;
const META_RECOVERY_INTERVAL_MS = 60_000;
let recoveryRunning = false;
let interestEmailRunning=false;
async function recoverInterestEmails(){
  if(interestEmailRunning)return;
  interestEmailRunning=true;
  try {
    const outcomes = await Promise.allSettled([processInterestEmails(), processHumanAssistanceEmails()]);
    outcomes.forEach((outcome, index) => {
      if (outcome.status === "rejected") {
        console.error("Error en correo de", index ? "atención humana" : "disponibilidad",
          outcome.reason?.code || outcome.reason?.name || "unknown");
      }
    });
  }
  finally{interestEmailRunning=false;}
}
let bookingAlertRecoveryRunning = false;
let templateReviewRunning = false;

async function recoverMetaMessages() {
  if (recoveryRunning) return;
  recoveryRunning = true;
  try {
    const recovered = await recoverPendingMessages();
    if (recovered > 0) {
      console.log("Mensajes Meta pendientes puestos nuevamente en cola:", recovered);
    }
  } catch (error) {
    console.error("No se pudieron recuperar los mensajes Meta pendientes:", error.message);
  } finally {
    recoveryRunning = false;
  }
}

async function recoverBookingAlerts() {
  if (bookingAlertRecoveryRunning || !env.bookingAlert.enabled) return;
  bookingAlertRecoveryRunning = true;
  try {
    const result = await deliverPendingBookingAlerts();
    if (result.sent > 0) {
      console.info("Alertas de reserva entregadas a Meta:", result.sent);
    }
  } catch (error) {
    console.error("No se pudieron procesar alertas de reserva:", error.message);
  } finally {
    bookingAlertRecoveryRunning = false;
  }
}

async function recoverTemplateReview() {
  if (templateReviewRunning) return;
  templateReviewRunning = true;
  try {
    await processMetaTemplateReview();
  } catch (error) {
    console.error("Error consultando el estado de la plantilla Meta:", error.name);
  } finally {
    templateReviewRunning = false;
  }
}

validateProductionConfig();

// Iniciamos el servidor backend
const server = app.listen(PORT, async () => {
  console.log(`Servidor backend corriendo en puerto ${PORT}`);

  const databaseConnected = await testDatabaseConnection();

  if (databaseConnected) {
    console.log("Conexión a la base de datos verificada correctamente.");
    await recoverMetaMessages();
    await recoverBookingAlerts();
    void recoverInterestEmails();
    await recoverTemplateReview();
    void processNextQaRun();
  } else {
    console.error("No se pudo verificar la conexión a la base de datos.");
  }
});

// Un mensaje ya guardado puede quedar pendiente si el proceso cae después del
// 200 del webhook. La recuperación periódica evita esperar al próximo deploy.
const recoveryTimer = setInterval(() => {
  void recoverMetaMessages();
  void recoverBookingAlerts();
  void recoverInterestEmails();
  void recoverTemplateReview();
  void processNextQaRun();
}, META_RECOVERY_INTERVAL_MS);
recoveryTimer.unref();

async function shutdown(signal) {
  console.log(`${signal} recibido. Cerrando el servidor...`);
  clearInterval(recoveryTimer);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
