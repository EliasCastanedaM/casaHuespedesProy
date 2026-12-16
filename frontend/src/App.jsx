import ChpGestion from "./pages/admin/ChpGestion";
import StatisticsAdmin from "./pages/admin/StatisticsAdmin";
import AiUsageAdmin from "./pages/admin/AiUsageAdmin";
import ScrollToHash from "./components/ScrollToHash";
import SeoManager from "./components/SeoManager";
import { Routes, Route, Navigate } from "react-router-dom";
import ProtectedAdminRoute from "./components/ProtectedAdminRoute";
import PublicLayout from "./layouts/PublicLayout";
import AdminLayout from "./layouts/AdminLayout";
import ScheduleAdmin from "./pages/admin/ScheduleAdmin";
import OperationsCalendar from "./pages/admin/OperationsCalendar";
import InquiriesAdmin from "./pages/admin/InquiriesAdmin";
import AvailabilityInterestsAdmin from "./pages/admin/AvailabilityInterestsAdmin";
import Home from "./pages/public/Home";
import Rooms from "./pages/public/Rooms";
import Booking from "./pages/public/Booking";
import RoomDetail from "./pages/public/RoomDetail";
import Services from "./pages/public/Services";
import Gallery from "./pages/public/Gallery";
import Tourism from "./pages/public/Tourism";
import WhatToDo from "./pages/public/WhatToDo";
import Contact from "./pages/public/Contact";
import PaymentResult from "./pages/public/PaymentResult";
import PrivacyPolicy from "./pages/public/PrivacyPolicy";
import TermsAndConditions from "./pages/public/TermsAndConditions";
import DataDeletion from "./pages/public/DataDeletion";

import Login from "./pages/admin/Login";
import SecurityAdmin from "./pages/admin/SecurityAdmin";
import RecoverAdminPassword from "./pages/admin/RecoverAdminPassword";
import Dashboard from "./pages/admin/Dashboard";
import BookingsAdmin from "./pages/admin/BookingsAdmin";
import CustomersAdmin from "./pages/admin/CustomersAdmin";
import RoomsAdmin from "./pages/admin/RoomsAdmin";
import GalleryAdmin from "./pages/admin/GalleryAdmin";
import MessagesAdmin from "./pages/admin/MessagesAdmin";
import CommercialAdmin from "./pages/admin/CommercialAdmin";
import WhatsAppCoexistenceAdmin from "./pages/admin/WhatsAppCoexistenceAdmin";

export default function App() {
  return (
    <>
      <SeoManager />
      <ScrollToHash />

      <Routes>
        <Route path="/turismo" element={<Tourism />} />

        <Route element={<PublicLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/que-hacer-en-pimentel" element={<WhatToDo />} />
          <Route path="/habitaciones" element={<Rooms />} />
          <Route path="/habitaciones/:id" element={<RoomDetail />} />
          <Route
            path="/disponibilidad"
            element={<Navigate to="/habitaciones" replace />}
          />
          <Route path="/reservar" element={<Booking />} />
          <Route path="/servicios" element={<Services />} />
          <Route path="/galeria" element={<Gallery />} />
          <Route path="/contacto" element={<Contact />} />
          <Route path="/pago-resultado" element={<PaymentResult />} />
          <Route path="/politica-privacidad" element={<PrivacyPolicy />} />
          <Route
            path="/terminos-y-condiciones"
            element={<TermsAndConditions />}
          />
          <Route path="/eliminacion-datos" element={<DataDeletion />} />
        </Route>

        <Route path="/admin/login" element={<Login />} />
        <Route path="/admin/restablecer-clave" element={<RecoverAdminPassword />} />

        <Route element={<ProtectedAdminRoute />}>
          <Route path="/gestion" element={<ChpGestion />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="seguridad" element={<SecurityAdmin />} />
            <Route path="reservas" element={<BookingsAdmin />} />
            <Route path="consultas" element={<InquiriesAdmin />} />
            <Route path="solicitudes-disponibilidad" element={<AvailabilityInterestsAdmin />} />
            <Route path="mensajes" element={<MessagesAdmin />} />
            <Route path="coexistencia-whatsapp" element={<WhatsAppCoexistenceAdmin />} />
            <Route path="calendario" element={<OperationsCalendar />} />
            <Route path="horarios" element={<ScheduleAdmin />} />
            <Route path="reglas-comerciales" element={<CommercialAdmin />} />
            <Route path="clientes" element={<CustomersAdmin />} />
            <Route path="habitaciones" element={<RoomsAdmin />} />
            <Route path="galeria" element={<GalleryAdmin />} />
            <Route path="estadisticas" element={<StatisticsAdmin />} />
            <Route path="consumo-ia" element={<AiUsageAdmin />} />
          </Route>
        </Route>
      </Routes>
    </>
  );
}
