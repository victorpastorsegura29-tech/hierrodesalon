// Código de verificación de los informes PDF de las calculadoras.
//
// Al descargar un informe se guarda en la base un resumen de lo que dice
// (calculadora, datos de entrada, resultado y quién lo emite) con un código
// corto. El PDF lleva ese código y un QR a /verificar: quien recibe el informe
// puede comprobar que las cifras son las que salieron de la calculadora y que
// nadie las ha cambiado después.
//
// No se guardan los datos del cliente ni de la obra, ni las observaciones.
// Este archivo lo usan la web y la función del servidor (por eso las
// importaciones van con rutas relativas).

import { z } from "zod";

/** Letras del código: base32 de Crockford (sin I, L, O ni U, que se confunden). */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 10 letras = 50 bits: no se puede adivinar uno ajeno probando. */
export const CODE_LENGTH = 10;

const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** Página donde se comprueba un informe (lleva el código detrás). */
export const VERIFY_PATH = "/verificar";

/** Tamaño máximo del resumen guardado, en caracteres de JSON. */
export const MAX_SUMMARY_CHARS = 12_000;

export function isReportCode(value: unknown): value is string {
  return typeof value === "string" && CODE_PATTERN.test(value);
}

/**
 * Lo que escribe una persona (con guiones, espacios, minúsculas, O por 0...)
 * convertido en un código; null si no puede serlo.
 */
export function normalizeReportCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/[\s\-–.·]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  return isReportCode(code) ? code : null;
}

/** «K7Q2M9XA3B» → «K7Q2M-9XA3B», más fácil de leer y de dictar. */
export function formatReportCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Código nuevo al azar (con el generador criptográfico del navegador o del servidor). */
export function newReportCode(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(CODE_LENGTH));
  let code = "";
  for (const byte of bytes) code += CODE_ALPHABET[byte % 32];
  return code;
}

/** Dirección que abre el QR. */
export function verifyUrl(siteUrl: string, code: string): string {
  return `${siteUrl}${VERIFY_PATH}?c=${code}`;
}

const text = (max: number) => z.string().trim().max(max);

/** Estado del resultado, el mismo que el semáforo de la calculadora. */
const statusSchema = z.enum(["cumple", "limite", "no-cumple", "informativo"]);

/** Resumen que se guarda y que enseña la página de verificación. */
export const summarySchema = z.object({
  v: z.literal(1),
  /** Nombre de la calculadora: «Caída de tensión». */
  title: text(120).min(1),
  /** Norma que aplica: «REBT · ITC-BT-19». */
  norm: text(120),
  /** Dirección de la calculadora en la web («/electricidad/caida-de-tension»). */
  path: z.string().max(120).regex(/^\/(?!\/)[a-z0-9\-/]*$/),
  /** Fecha y hora del informe (ISO). */
  date: z.string().max(40).refine((value) => !Number.isNaN(Date.parse(value)), "fecha"),
  inputs: z
    .array(z.tuple([text(160), text(200), text(24)]))
    .max(80),
  result: z.object({
    label: text(160),
    value: text(60),
    unit: text(24),
    status: statusSchema,
    /** Lo que falta por comprobar, si todo lo demás cumple. Opcional: los informes antiguos no lo llevan. */
    pending: text(120).optional(),
    limit: z
      .object({ value: text(60), unit: text(24), label: text(160), reference: text(160) })
      .nullable(),
  }),
  secondary: z.array(z.tuple([text(160), text(200)])).max(40),
  warnings: z.array(text(400)).max(20),
  normativeVersion: text(40),
  /** Parte de la dirección que vuelve a abrir la calculadora con estos datos (si la calculadora lo permite). */
  reopen: z
    .string()
    .max(1500)
    .regex(/^[A-Za-z0-9\-._~%=&+,;:]*$/)
    .nullable(),
});

export type ReportSummary = z.infer<typeof summarySchema>;

/** Lo que guarda el servidor: el resumen y quién lo emite (el nombre que sale en el membrete). */
export const registerSchema = z.object({
  summary: summarySchema,
  issuer: text(160).nullable(),
});

export type RegisterRequest = z.infer<typeof registerSchema>;

/** Lo que devuelve la comprobación de un código. */
export interface VerifiedReport {
  code: string;
  /** Cuándo se guardó en la base (ISO): no se puede inventar desde el navegador. */
  createdAt: string;
  issuer: string | null;
  summary: ReportSummary;
}

export function parseRegisterRequest(value: unknown): RegisterRequest | null {
  const parsed = registerSchema.safeParse(value);
  if (!parsed.success) return null;
  if (JSON.stringify(parsed.data.summary).length > MAX_SUMMARY_CHARS) return null;
  return parsed.data;
}

export function parseVerifiedReport(value: unknown): VerifiedReport | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (!isReportCode(record.code) || typeof record.createdAt !== "string") return null;
  const summary = summarySchema.safeParse(record.summary);
  if (!summary.success) return null;
  const issuer = typeof record.issuer === "string" && record.issuer.trim() !== "" ? record.issuer : null;
  return { code: record.code, createdAt: record.createdAt, issuer, summary: summary.data };
}

/**
 * De una dirección IPv6, la parte que identifica a la conexión (los cuatro
 * primeros grupos): cada casa recibe miles de millones de direcciones, y
 * contándolas de una en una el tope no frenaría a nadie. Una IPv4 queda igual.
 */
export function networkOf(ip: string): string {
  const address = ip.trim().toLowerCase();
  if (!address.includes(":")) return address;
  // «::ffff:1.2.3.4» es una IPv4 escrita como IPv6
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return mapped[1];
  const [head, tail] = address.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(":") : [];
    while (groups.length + rest.length < 8) groups.push("0");
    groups.push(...rest);
  }
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

/**
 * Huella de la IP para frenar abusos (muchos registros seguidos desde el mismo
 * sitio). Cambia cada día y la base la borra al día siguiente.
 */
export async function ipFingerprint(ip: string, day: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`instalacalc-informes|${day}|${networkOf(ip)}`)));
  return Array.from(bytes.slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
