// Mensajes listos para mandar al cliente por WhatsApp o email. Solo se abren
// en la app del instalador: la web no envía nada por su cuenta.

import { longDate } from "./fechas";
import type { Client, Installation } from "./tipos";

/** Texto para ofrecer la inspección periódica antes de que venza. */
export function inspectionOfferText(client: Client, installation: Installation, due: string, overdue: boolean): string {
  const greeting = `Hola, ${client.name.split(" ")[0]}.`;
  const when = overdue
    ? `La inspección periódica de la instalación eléctrica de ${installation.address} venció el ${longDate(due)}.`
    : `La inspección periódica de la instalación eléctrica de ${installation.address} vence el ${longDate(due)}.`;
  return `${greeting} ${when} La pide el Reglamento de Baja Tensión (ITC-BT-05) y la hace un organismo de control. Si quieres, revisamos antes la instalación y lo dejamos todo preparado. ¿Te viene bien que pasemos?`;
}

/** Deja solo los dígitos de un teléfono y añade el 34 si es un número español de 9 cifras. */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length === 9) return `34${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return digits.replace(/^00/, "");
  return null;
}

export function whatsappLink(phone: string, text: string): string | null {
  const number = whatsappNumber(phone);
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null;
}

export function mailLink(email: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function telLink(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
