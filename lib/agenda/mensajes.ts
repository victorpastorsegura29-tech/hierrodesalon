// Mensajes listos para mandar al cliente por WhatsApp o email. Solo se abren
// en la app del instalador: la web no envía nada por su cuenta.

import { longDate } from "./fechas";
import type { Client, Installation } from "./tipos";

/** Palabras que dicen que el cliente no es una persona, sino una comunidad o un negocio. */
const NOT_A_PERSON =
  /\b(comunidad|cdad|propietarios|vecinos|bar|cafeter[ií]a|restaurante|hotel|hostal|tienda|taller|talleres|cl[ií]nica|farmacia|colegio|escuela|instituto|ayuntamiento|asociaci[oó]n|fundaci[oó]n|club|gimnasio|supermercado|panader[ií]a|peluquer[ií]a|garaje|parking|edificio|residencia|academia|grupo|hermanos|hnos|hijos|construcciones|promociones|inmobiliaria|industrias|cooperativa)\b|\b(s\.?\s?l\.?\s?(u|l|p)?|s\.?\s?a\.?(\s?u)?|c\.?\s?[bp]|s\.?\s?coop)\.?\s*$|^c\.?\s?p\.?\s|\d/i;

/** «Hola, Ana.» si el cliente es una persona; «Hola.» si es una comunidad, un negocio o una empresa. */
export function greetingFor(name: string): string {
  const clean = name.trim();
  const first = clean.split(/\s+/)[0] ?? "";
  return first.length < 2 || first.includes(".") || NOT_A_PERSON.test(clean) ? "Hola." : `Hola, ${first}.`;
}

/** Texto para ofrecer la inspección periódica antes de que venza. */
export function inspectionOfferText(client: Client, installation: Installation, due: string, overdue: boolean): string {
  const greeting = greetingFor(client.name);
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
