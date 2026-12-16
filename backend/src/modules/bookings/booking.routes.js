// Importamos Router de Express
import { Router } from "express";

// Importamos controladores de reservas
import {
  checkAvailabilityController,
  createBookingController,
  deleteBookingController,
  getBookingPaymentStatusController,
  getAllBookingsController,
  getInternalCalendarController,
  reportBookingPaymentController,
  updateBookingStatusController,
} from "./booking.controller.js";

import { requireAdminAuth, requireAdminRole } from "../../middlewares/authMiddleware.js";

// Creamos router de reservas
import {createManualBooking,manualRooms,listOperationalBookings,changeManualBooking} from "./manual.service.js";
const router = Router();
const manualEnabled=(_req,res,next)=>{
 res.setHeader("Cache-Control","no-store");
 if(process.env.CHP_MANUAL_BOOKINGS!=="true")return res.status(503).json({success:false,message:"Gestión de reservas todavía no habilitada."});
 next();
};
router.get("/manual/rooms",requireAdminAuth,requireAdminRole,manualEnabled,async(req,res,next)=>{
 try{res.json({success:true,data:await manualRooms(req.query)});}catch(e){next(e);}
});
router.post("/manual",requireAdminAuth,requireAdminRole,manualEnabled,async(req,res,next)=>{
 try{res.status(201).json({success:true,data:await createManualBooking(req.body,req.user)});}catch(e){next(e);}
});

router.get("/manual/list",requireAdminAuth,requireAdminRole,manualEnabled,async(req,res,next)=>{
 try{res.json({success:true,data:await listOperationalBookings(req.query)});}catch(e){next(e);}
});
router.patch("/manual/:id",requireAdminAuth,requireAdminRole,manualEnabled,async(req,res,next)=>{
 try{res.json({success:true,data:await changeManualBooking(req.params.id,req.body,req.user)});}catch(e){next(e);}
});
// Ruta pública para validar disponibilidad de una categoría
router.post("/check-availability", checkAvailabilityController);

// Ruta para crear una reserva
router.post("/", createBookingController);

// El huésped avisa que ya realizó el pago
router.post(
  "/:id/report-payment",
  reportBookingPaymentController
);

// Consulta pública del estado del pago
router.get(
  "/:id/payment-status",
  getBookingPaymentStatusController
);

// Calendario interno de solo lectura. Nunca consulta canales externos.
router.get("/calendar", requireAdminAuth, getInternalCalendarController);

// Ruta protegida para listar reservas
router.get(
  "/",
  requireAdminAuth,
  getAllBookingsController
);

// Ruta protegida para actualizar el estado
router.put(
  "/:id/status",
  requireAdminAuth,
  requireAdminRole,
  updateBookingStatusController
);

// Ruta protegida para eliminar definitivamente una reserva
router.delete(
  "/:id",
  requireAdminAuth,
  requireAdminRole,
  deleteBookingController
);

// Exportamos router
export default router;