// Correo al titular cuando alguien paga y su cuenta ya no existe.

import { ownerEmail, type OwnerEmail } from "../diaria/tareas";

export function paidWithoutAccountEmail(reference: string): OwnerEmail {
  const subscription = reference.startsWith("sub_");
  return ownerEmail("Un cobro sin cuenta", "Han pagado y la cuenta ya no existe", [
    `Alguien ha pagado ${subscription ? "una suscripción" : "unos documentos"} después de borrar su cuenta, así que no ha recibido nada.`,
    `Búscalo en Stripe por esta referencia: ${reference}. ${subscription ? "Cancela la suscripción, para que no se le cobre más, y devuelve el dinero." : "Devuelve el dinero."}`,
  ]);
}
