// Desistimiento de una compra hecha en la web (/desistir): qué se pide, cómo se
// comprueba y qué texto queda. Lo usan el formulario (navegador) y la función
// de Cloudflare (functions/api/desistir.ts): sin nada de Next ni de React.
//
// Norma: artículo 106 bis del texto refundido de la Ley General para la Defensa
// de los Consumidores y Usuarios (Real Decreto Legislativo 1/2007), en vigor
// desde el 25-ene-2027, leído el 22/12/2026 en
// https://boe.es/buscar/act.php?id=BOE-A-2007-20555
//  - 1: enlace «desistir del contrato aquí», destacado y siempre disponible.
//  - 2: se pide el nombre, qué contrato es y a qué correo va la confirmación.
//  - 3: se presenta con un botón que solo dice «Confirmar desistimiento».
//  - 4: acuse de recibo con el contenido, la fecha y la hora.
//  - 6: ni más pasos ni más datos que los necesarios. Por eso no hace falta
//    entrar en la cuenta, no se pregunta el motivo y nada se rechaza por plazo.

import { owner, siteConfig } from "../../config/sitio";
import { isValidEmail, normalizeEmail } from "../aviso-pro/datos";

/** Texto del enlace, el que propone la ley. */
export const WITHDRAW_LABEL = "Desistir del contrato aquí";
/** Texto del botón que presenta la declaración: la ley no deja añadirle nada. */
export const CONFIRM_LABEL = "Confirmar desistimiento";
export const WITHDRAW_PATH = "/desistir";

export const CONTRACTS = [
  { value: "pro", label: "Plan Pro" },
  { value: "proPlanos", label: "Plan Pro con planos" },
  { value: "packs", label: "Documentos sueltos (pack)" },
] as const;

export type Contract = (typeof CONTRACTS)[number]["value"];

export const MAX_NAME_LENGTH = 120;

/**
 * Enlaces en el nombre: con «http://» o «www.», o una dirección a secas
 * («malo.com»), que muchos programas de correo convierten en enlace. Solo las
 * terminaciones corrientes, para no rechazar «M.Carmen» o «Reformas Ruiz S.L.».
 */
const LINK = /:\/\/|www\.|[@<>]|[\p{L}\d-]\.(?:com|net|org|es|eu|info|biz|io|co|me|ly|app|dev|shop|store|online|site|web|xyz|top|club|link|click|vip|pro|live|ru|cn|tk)(?![\p{L}\d])/iu;

/** Lo que declara el comprador. */
export interface Declaration {
  name: string;
  contract: Contract;
  /** Día de la compra (AAAA-MM-DD), si lo recuerda. */
  purchasedOn: string | null;
  /** Correo de la cuenta con la que compró. */
  accountEmail: string;
  /** Correo al que va el acuse de recibo. */
  receiptEmail: string;
}

/** Una declaración ya presentada, con su número y su hora. */
export interface Withdrawal extends Declaration {
  id: string;
  /** Fecha y hora en que llegó, en ISO (UTC). */
  submittedAt: string;
}

export type DeclarationField = keyof Declaration;
export type DeclarationResult = { ok: true; value: Declaration } | { ok: false; field: DeclarationField; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** ¿Es un día que existe? */
function isDate(value: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** El día de hoy en Madrid, AAAA-MM-DD. */
export function madridDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Comprueba lo escrito en el formulario (en el navegador y otra vez en el servidor). */
export function parseDeclaration(input: unknown, now: Date = new Date()): DeclarationResult {
  const data = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : "");
  const fail = (field: DeclarationField, error: string): DeclarationResult => ({ ok: false, field, error });

  const name = text("name").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!name) return fail("name", "Escribe tu nombre.");
  // El nombre sale en un correo: sin enlaces, para que nadie lo use para mandar publicidad.
  if (name.length > MAX_NAME_LENGTH || LINK.test(name)) return fail("name", "Escribe solo tu nombre y apellidos.");

  const contract = CONTRACTS.find((option) => option.value === data.contract)?.value;
  if (!contract) return fail("contract", "Elige qué compraste.");

  const purchasedOn = text("purchasedOn").trim();
  if (purchasedOn && (!isDate(purchasedOn) || purchasedOn > madridDay(now))) {
    return fail("purchasedOn", "Revisa la fecha de la compra, o déjala vacía si no la recuerdas.");
  }

  const accountEmail = normalizeEmail(text("accountEmail"));
  if (!isValidEmail(accountEmail)) return fail("accountEmail", "Escribe el correo de la cuenta con la que compraste.");
  const receiptEmail = normalizeEmail(text("receiptEmail")) || accountEmail;
  if (!isValidEmail(receiptEmail)) return fail("receiptEmail", "Ese correo no parece válido. Revísalo.");

  return { ok: true, value: { name, contract, purchasedOn: purchasedOn || null, accountEmail, receiptEmail } };
}

/** AAAA-MM-DD → «22 de diciembre de 2026». */
export function longDate(day: string): string {
  return new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

/** «22 de diciembre de 2026, a las 10:32:05 (hora peninsular española)». */
export function submittedText(iso: string): string {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(at);
  return `${longDate(madridDay(at))}, a las ${time} (hora peninsular española)`;
}

/** Último día para devolver el dinero: 14 días naturales desde que se recibe (artículo 107.1). */
export function refundDeadline(iso: string): string {
  const day = new Date(`${madridDay(new Date(iso))}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 14);
  return longDate(day.toISOString().slice(0, 10));
}

/** Número corto para nombrarlo en un correo. */
export function reference(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function contractLabel(contract: Contract): string {
  return CONTRACTS.find((option) => option.value === contract)?.label ?? contract;
}

/** La frase con la que se desiste, según el modelo del anexo I.B. */
export function declarationSentence(declaration: Declaration): string {
  const bought = declaration.purchasedOn ? `, comprado el ${longDate(declaration.purchasedOn)}` : "";
  return `Por la presente comunico que desisto de mi contrato de ${siteConfig.name}: ${contractLabel(declaration.contract)}${bought}.`;
}

/** Los datos de la declaración, uno por línea. */
export function declarationRows(declaration: Declaration): Array<{ label: string; value: string }> {
  return [
    { label: "Nombre", value: declaration.name },
    { label: "Contrato", value: contractLabel(declaration.contract) },
    { label: "Fecha de la compra", value: declaration.purchasedOn ? longDate(declaration.purchasedOn) : "No la recuerdo" },
    { label: "Correo de la cuenta", value: declaration.accountEmail },
    { label: "Correo para el justificante", value: declaration.receiptEmail },
  ];
}

/** La declaración entera como texto: para la copia y para mandarla por correo si la web falla. */
export function declarationText(declaration: Declaration, submitted?: { id: string; submittedAt: string }): string {
  return [
    `A la atención de ${[owner.name, owner.address, owner.contactEmail].filter(Boolean).join(", ")}`,
    "",
    declarationSentence(declaration),
    "",
    ...declarationRows(declaration).map((row) => `${row.label}: ${row.value}`),
    ...(submitted ? ["", `Presentado el ${submittedText(submitted.submittedAt)}`, `Referencia: ${reference(submitted.id)}`] : []),
  ].join("\r\n");
}

/** Enlace para mandar la declaración por correo, que también vale (artículo 106). */
export function declarationMailto(declaration: Declaration): string {
  return `mailto:${owner.contactEmail ?? ""}?subject=${encodeURIComponent("Desistimiento de mi compra")}&body=${encodeURIComponent(declarationText(declaration))}`;
}
