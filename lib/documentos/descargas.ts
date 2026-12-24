// Antes de gastar un documento del plan, la web enseña con qué datos se
// reconoce la obra y pide que se confirme (si después se cambian, cuenta como
// otra obra). Aquí está lo que decide si hay que preguntar y qué se enseña;
// la interfaz está en app/documentos/documentos-vista.tsx.
//
// Para no preguntar dos veces por la misma obra se apuntan en este dispositivo
// las huellas (SHA-256, nunca los datos) de lo ya descargado con cada cuenta.
// Lo pagado con un documento suelto o con el plan también lo sabe la cuenta
// (`paidKeys`); lo gratis solo lo sabe la base al pedir permiso, y por eso se
// apunta aquí.

import type { Dossier } from "./tipos";

export const DOWNLOADED_STORAGE_KEY = "instalacalc:documentos:descargados:v1";

/** Huellas que se guardan por cuenta (las más recientes). */
export const MAX_REMEMBERED = 500;

type Remembered = Record<string, string[]>;

function read(storage: Pick<Storage, "getItem">): Remembered {
  try {
    const parsed = JSON.parse(storage.getItem(DOWNLOADED_STORAGE_KEY) ?? "null") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Remembered = {};
    for (const [user, keys] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(keys)) out[user] = keys.filter((key): key is string => typeof key === "string" && /^[0-9a-f]{64}$/.test(key));
    }
    return out;
  } catch {
    return {};
  }
}

/** ¿Esa cuenta ya descargó en este dispositivo la obra con esa huella? */
export function wasDownloaded(storage: Pick<Storage, "getItem">, userId: string, key: string): boolean {
  return read(storage)[userId]?.includes(key) ?? false;
}

/** Apunta que esa cuenta ya descargó la obra con esa huella. Sin sitio, no pasa nada: solo se volverá a preguntar. */
export function rememberDownload(storage: Pick<Storage, "getItem" | "setItem">, userId: string, key: string): void {
  const all = read(storage);
  const keys = (all[userId] ?? []).filter((candidate) => candidate !== key);
  keys.unshift(key);
  all[userId] = keys.slice(0, MAX_REMEMBERED);
  try {
    storage.setItem(DOWNLOADED_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Dispositivo lleno: la próxima vez se vuelve a preguntar
  }
}

export interface ConfirmInput {
  /** Los límites de los planes están encendidos (cobros reales). */
  limitsOn: boolean;
  /** Es uno de los ejemplos: no gasta nada. */
  example: boolean;
  /** Hay alguien dentro (sin cuenta, la base contesta «invitado» y no se gasta nada). */
  signedIn: boolean;
  /** Pro o Pro con planos: no paga por obra. */
  pro: boolean;
  /** Esa obra ya se descargó antes con esta cuenta (en este dispositivo o pagada en la cuenta). */
  known: boolean;
}

/** ¿Hay que confirmar antes de pedir el permiso que gasta un documento? */
export function needsConfirmation(input: ConfirmInput): boolean {
  return input.limitsOn && input.signedIn && !input.example && !input.pro && !input.known;
}

/** Lo que queda en la cuenta para una obra nueva. */
export interface DocumentBalance {
  /** Documentos gratis que quedan este mes; null si no se sabe. */
  freeLeft: number | null;
  /** Documentos sueltos que quedan; null si no se sabe. */
  credits: number | null;
}

/** ¿Puede elegir entre un documento gratis (con marca) y uno suelto (con su logo)? */
export function canChoose(pending: DocumentBalance): boolean {
  return (pending.freeLeft ?? 0) > 0 && (pending.credits ?? 0) > 0;
}

/** Sin gratis pero con documentos sueltos: la descarga gasta uno, y sale con su logo. */
export function spendsCredit(pending: DocumentBalance): boolean {
  return pending.freeLeft === 0 && (pending.credits ?? 0) > 0;
}

const left = (count: number) => (count === 1 ? "te queda 1" : `te quedan ${count}`);

/** Qué gasta la descarga de una obra nueva, en una frase. */
export function costText(pending: DocumentBalance): string {
  if (canChoose(pending)) {
    return `Es una obra nueva. Con un documento suelto (${left(pending.credits ?? 0)}) sale con tu logo; con uno de los gratis de este mes (${left(pending.freeLeft ?? 0)}), con la marca de InstalaCalc.`;
  }
  if (pending.freeLeft !== null && pending.freeLeft > 0) {
    return `Es una obra nueva: gasta uno de los documentos gratis de este mes (te ${pending.freeLeft === 1 ? "queda 1" : `quedan ${pending.freeLeft}`}).`;
  }
  if (pending.freeLeft === 0 && pending.credits !== null && pending.credits > 0) {
    return `Es una obra nueva: gasta un documento suelto (te ${pending.credits === 1 ? "queda 1" : `quedan ${pending.credits}`}).`;
  }
  return "Es una obra nueva: gasta un documento de tu plan.";
}

export interface IdentityField {
  label: string;
  value: string;
}

/** Los tres datos con los que se reconoce la obra (lib/documentos/huella.ts), para enseñarlos antes de gastar. */
export function identityFields(dossier: Dossier): { fields: IdentityField[]; empty: boolean } {
  const fields: IdentityField[] = [
    { label: "NIF del titular", value: dossier.holder.idNumber.trim() },
    { label: "Dirección de la instalación", value: dossier.site.address.trim() },
    { label: "Código postal", value: dossier.site.postalCode.trim() },
  ];
  return { fields, empty: fields.every((field) => field.value === "") };
}
