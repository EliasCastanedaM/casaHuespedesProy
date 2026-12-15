import express from "express";
import cors from "cors";
import helmet from "helmet";

import { env } from "./config/env.js";
import { errorMiddleware } from "./middlewares/errorMiddleware.js";
import { notFoundMiddleware } from "./middlewares/notFoundMiddleware.js";
import {
  aiLimiter,
  apiLimiter,
} from "./middlewares/rateLimiters.js";

import authRoutes from "./modules/auth/auth.routes.js";
import aiRoutes from "./modules/ai/ai.routes.js";
import aiUsageRoutes from "./modules/ai/ai.usage.routes.js";
import privacyRoutes from "./modules/privacy/privacy.routes.js";
import blockedSlotRoutes from "./modules/blockedSlots/blockedSlot.routes.js";
import bookingRoutes from "./modules/bookings/booking.routes.js";
import customerRoutes from "./modules/customers/customer.routes.js";
import galleryRoutes from "./modules/gallery/gallery.routes.js";
import inquiryRoutes from "./modules/inquiries/inquiry.routes.js";
import metaRoutes from "./modules/meta/meta.routes.js";
import interestRoutes from "./modules/availabilityInterest/interest.routes.js";
import roomRoutes from "./modules/rooms/room.routes.js";
import serviceRoutes from "./modules/services/service.routes.js";
import commercialRoutes from "./modules/commercial/commercial.routes.js";
import hotelProfileRoutes from "./modules/hotel/hotelProfile.routes.js";
import settingRoutes from "./modules/settings/setting.routes.js";
import availabilityRoutes from "./routes/availability.routes.js";

const app = express();

const officialFrontendOrigins = new Set([
  "https://www.casahuespedespimentel.com",
  "https://casahuespedespimentel.com",
  "https://casa-huespedes-proy.vercel.app",
]);

// Render funciona detrás de un proxy. Así el límite usa la IP real del cliente.
app.set("trust proxy", 1);

app.use(helmet({ crossOriginResourcePolicy: false }));

app.use(
  cors({
    origin(origin, callback) {
      // Las llamadas servidor-a-servidor no envían la cabecera Origin.
      if (!origin || env.frontendUrls.includes(origin) || officialFrontendOrigins.has(origin)) {
        callback(null, true);
        return;
      }

      const error = new Error("Origen no permitido por CORS.");
      error.statusCode = 403;
      callback(error);
    },
    credentials: true,
  })
);

// La sincronización inicial de WhatsApp Business App puede entregar lotes de
// historial superiores a 1 MB. Esta excepción es SOLO para el webhook firmado.
function captureRawMetaBody(req, _res, buffer) {
  req.rawBody = Buffer.from(buffer);
}
app.use("/api/meta/webhook", express.json({
  limit: "8mb",
  verify: captureRawMetaBody,
}));
app.use(express.json({
  limit: "1mb",
  verify: captureRawMetaBody,
}));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

app.get("/", (_req, res) => {
  res.json({
    success: true,
    message: "API Casa Huéspedes Pimentel funcionando",
  });
});

app.get("/api/health", (_req, res) => {
  res.json({
    success: true,
    status: "OK",
    service: "Casa Huéspedes Pimentel API",
    aiConfigured: Boolean(env.openai.apiKey),
    deployedCommit: process.env.RENDER_GIT_COMMIT || null,
  });
});

// Meta puede entregar ráfagas y reintentos; no usa el limitador genérico.
app.use("/api/meta", metaRoutes);
app.use("/api/admin/availability-interests", apiLimiter, interestRoutes);

app.use("/api/auth", apiLimiter, authRoutes);
app.use("/api/ai", aiLimiter, aiRoutes);
app.use("/api/admin/ai-usage", apiLimiter, aiUsageRoutes);
app.use("/api/admin/privacy", apiLimiter, privacyRoutes);
app.use("/api/rooms", apiLimiter, roomRoutes);
app.use("/api/services", apiLimiter, serviceRoutes);
app.use("/api/admin/commercial", apiLimiter, commercialRoutes);
app.use("/api/hotel/profile", apiLimiter, hotelProfileRoutes);
app.use("/api/bookings", apiLimiter, bookingRoutes);
app.use("/api/customers", apiLimiter, customerRoutes);
app.use("/api/gallery", apiLimiter, galleryRoutes);
app.use("/api/inquiries", apiLimiter, inquiryRoutes);
app.use("/api/settings", apiLimiter, settingRoutes);
app.use("/api/blocked-slots", apiLimiter, blockedSlotRoutes);
app.use("/api/availability", apiLimiter, availabilityRoutes);

app.use(notFoundMiddleware);
app.use(errorMiddleware);

export default app;
