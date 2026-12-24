import { env } from "../../config/env.js";

// Public checkout configured by the hotel. Never echo credentials, other URLs,
// or an invalid link. This is an informational welcome, not a payment request.
export const HOTEL_WEBSITE = "https://www.casahuespedespimentel.com";
export function welcomeLinks(lang="es", paymentUrl=env.culqiPaymentUrl) {
  const copy={
    es:["💳 Este es nuestro enlace de pago oficial por Culqi. Realiza el pago solo cuando nuestro asesor confirme la disponibilidad y el importe de tu reserva.","🌐 ¡Te invitamos a visitar nuestra página web y descubrir más sobre Casa Huéspedes Pimentel!"],
    en:["💳 This is our official Culqi payment link. Pay only after our advisor confirms availability and the amount for your reservation.","🌐 Visit our website to discover more about Casa Huéspedes Pimentel!"],
    pt:["💳 Este é nosso link oficial de pagamento pelo Culqi. Pague somente após nosso atendente confirmar a disponibilidade e o valor da reserva.","🌐 Visite nosso site e conheça mais sobre a Casa Huéspedes Pimentel!"],
    fr:["💳 Voici notre lien de paiement officiel Culqi. Payez uniquement après confirmation de la disponibilité et du montant de votre réservation par notre conseiller.","🌐 Nous vous invitons à découvrir la Casa Huéspedes Pimentel sur notre site !"]
  }[lang];
  const [payment,website]=copy;
  const url=String(paymentUrl||"").trim();
  return (/^https:\/\/express\.culqi\.com\/pago\/[a-zA-Z0-9_-]+\/?$/.test(url)?"\n\n"+payment+"\n"+url:"")+"\n\n"+website+"\n"+HOTEL_WEBSITE;
}
