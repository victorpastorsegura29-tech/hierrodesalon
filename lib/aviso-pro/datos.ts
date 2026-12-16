// Lista de aviso «Avísame cuando salga Pro». Este archivo lo usan a la vez el
// formulario (navegador) y la función de Cloudflare que guarda los correos
// (functions/api/avisame.ts), así que no puede importar nada de Next ni de React.

/**
 * Versión del texto de consentimiento. Si cambia lo que se promete en el
 * formulario (para qué se usa el correo), se sube la versión: así se sabe qué
 * aceptó cada persona.
 */
export const CONSENT_VERSION = "2026-12-16";

/** Lo que la persona acepta al marcar la casilla (se guarda junto al correo). */
export const CONSENT_TEXT =
  "Acepto que guarden mi correo para avisarme una sola vez cuando se puedan contratar los planes de pago. Nada de publicidad.";

/** Planes por los que se puede mostrar interés (ayuda a saber qué se demanda). */
export const INTEREST_OPTIONS = [
  { value: "pro", label: "Pro" },
  { value: "proPlanos", label: "Pro con planos" },
  { value: "packs", label: "Documentos sueltos" },
  { value: "nose", label: "Aún no lo sé" },
] as const;

export type Interest = (typeof INTEREST_OPTIONS)[number]["value"];

/** Lo que el formulario envía a /api/avisame. */
export interface WaitlistRequest {
  action: "alta" | "baja";
  email: string;
  interest?: Interest;
  consent?: boolean;
  /** Campo trampa: invisible para las personas; si llega relleno, es un robot. */
  website?: string;
}

/** Lo que se guarda por cada correo. Solo lo imprescindible. */
export interface WaitlistEntry {
  email: string;
  interest: Interest;
  consentVersion: string;
  consentText: string;
  /** Fecha y hora de la alta, en ISO (UTC). */
  createdAt: string;
}

export type ParseResult =
  | { ok: true; value: { action: "alta"; email: string; interest: Interest } }
  | { ok: true; value: { action: "baja"; email: string } }
  | { ok: true; value: { action: "robot" } }
  | { ok: false; error: string };

/** Longitud máxima de un correo según el estándar (RFC 5321). */
const MAX_EMAIL_LENGTH = 254;

/** Comprobación sencilla de correo: algo@algo.dominio, sin espacios. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** Correo en minúsculas y sin espacios alrededor, para no guardarlo dos veces. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email);
}

function isInterest(value: unknown): value is Interest {
  return INTEREST_OPTIONS.some((option) => option.value === value);
}

/** Revisa lo que llega del formulario. No se fía de nada: puede venir de cualquiera. */
export function parseWaitlistRequest(body: unknown): ParseResult {
  if (typeof body !== "object" || body === null) return { ok: false, error: "Petición no válida." };
  const data = body as Record<string, unknown>;

  // El robot recibe un «vale» para que no insista, pero no se guarda nada.
  if (typeof data.website === "string" && data.website.trim() !== "") return { ok: true, value: { action: "robot" } };

  if (typeof data.email !== "string") return { ok: false, error: "Escribe tu correo." };
  const email = normalizeEmail(data.email);
  if (!isValidEmail(email)) return { ok: false, error: "Ese correo no parece válido. Revísalo." };

  if (data.action === "baja") return { ok: true, value: { action: "baja", email } };
  if (data.action !== "alta") return { ok: false, error: "Petición no válida." };

  if (data.consent !== true) return { ok: false, error: "Marca la casilla para aceptar que guardemos tu correo." };
  const interest = data.interest === undefined ? "nose" : data.interest;
  if (!isInterest(interest)) return { ok: false, error: "Elige un plan de la lista." };

  return { ok: true, value: { action: "alta", email, interest } };
}

/** Clave con la que se guarda cada correo en Cloudflare (uno por correo). */
export function waitlistKey(email: string): string {
  return `correo:${email}`;
}
