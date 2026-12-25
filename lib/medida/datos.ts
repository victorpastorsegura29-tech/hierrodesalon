// Registro de uso y de errores: qué se cuenta y cómo se limpia antes de guardarlo.
//
// Se guardan sumas por día y página, nunca visitas: sin cookies, sin
// identificadores y sin nada escrito por la persona. De un fallo se guarda el
// mensaje del programa, limpio de textos entre comillas, correos y números,
// porque algunos navegadores meten ahí un trozo de los datos.

/** Lo que se cuenta: ver una página, usar una herramienta, descargar, chocar con el límite del plan y empezar un pago. */
export const USAGE_EVENTS = ["ver", "usar", "descargar", "limite", "pagar"] as const;
export type UsageEvent = (typeof USAGE_EVENTS)[number];

export interface UsageItem {
  event: UsageEvent;
  path: string;
}

export interface ErrorItem {
  /** `carga`: no se pudo descargar una pieza de la web. `fallo`: error del programa. */
  kind: "carga" | "fallo";
  name: string;
  message: string;
  path: string;
  /** Archivo y línea del programa. */
  place: string;
  /** Versión de la web. */
  build: string;
}

export interface MetricsPayload {
  events: UsageItem[];
  errors: ErrorItem[];
}

export const MAX_EVENTS = 40;
export const MAX_ERRORS = 5;

const PATH = /^\/[a-z0-9/-]{0,99}$/;

/** Página sin parámetros; lo que no parece una página de la web va todo junto. */
export function cleanPath(value: unknown): string {
  if (typeof value !== "string") return "(otras)";
  const path = value.replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
  return PATH.test(path) ? path : "(otras)";
}

/** Mensaje de un fallo sin nada que pueda venir de los datos de la persona. */
export function cleanMessage(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "(correo)")
    .replace(/https?:\/\/\S+/g, "(dirección)")
    // El nombre de una propiedad del programa ayuda a encontrar el fallo y no es un dato
    .replace(/\((reading|setting) ['"]([\w$]{1,40})['"]\)/g, "($1 $2)")
    .replace(/"[^"]*("|$)|'[^']*('|$)|`[^`]*(`|$)|«[^»]*(»|$)|“[^”]*(”|$)/g, "«…»")
    .replace(/\d{3,}/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** Archivo y línea de la primera pieza de la web que sale en la traza: «a1b2.js:1:2345». */
export function firstPlace(stack: unknown): string {
  if (typeof stack !== "string") return "";
  return /([\w~.-]+\.js(?::\d+){1,2})/.exec(stack)?.[1].slice(-120) ?? "";
}

const cleanPlace = (value: unknown): string => (typeof value === "string" && /^[\w~.-]+\.js(:\d+){1,2}$/.test(value) ? value.slice(-120) : "");
const cleanName = (value: unknown): string => (typeof value === "string" && /^[A-Za-z]{1,60}$/.test(value) ? value : "Error");
const cleanBuild = (value: unknown): string => (typeof value === "string" && /^\d{8,20}$/.test(value) ? value : "");

/** Comprueba y limpia lo que llega de un navegador. Null si no tiene la forma esperada. */
export function parseMetrics(body: unknown): MetricsPayload | null {
  if (typeof body !== "object" || body === null) return null;
  const { events, errors } = body as { events?: unknown; errors?: unknown };
  if (!Array.isArray(events) || !Array.isArray(errors)) return null;
  const payload: MetricsPayload = { events: [], errors: [] };
  for (const item of events.slice(0, MAX_EVENTS) as unknown[]) {
    const { event, path } = (item ?? {}) as { event?: unknown; path?: unknown };
    const known = USAGE_EVENTS.find((candidate) => candidate === event);
    if (known) payload.events.push({ event: known, path: cleanPath(path) });
  }
  for (const item of errors.slice(0, MAX_ERRORS) as unknown[]) {
    if (typeof item !== "object" || item === null) continue;
    const { kind, name, message, path, place, build } = item as Record<string, unknown>;
    if (kind !== "carga" && kind !== "fallo") continue;
    payload.errors.push({ kind, name: cleanName(name), message: cleanMessage(message), path: cleanPath(path), place: cleanPlace(place), build: cleanBuild(build) });
  }
  return payload.events.length + payload.errors.length > 0 ? payload : null;
}

/** Navegador y sistema en pocas palabras («Safari 18 en iPhone»): lo justo para reproducir un fallo. */
export function browserName(userAgent: string | null): string {
  if (!userAgent) return "";
  const system = /iPhone/.test(userAgent)
    ? "iPhone"
    : /iPad/.test(userAgent)
      ? "iPad"
      : /Android/.test(userAgent)
        ? "Android"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Mac OS X/.test(userAgent)
            ? "Mac"
            : /Linux|CrOS/.test(userAgent)
              ? "Linux"
              : "";
  const families: ReadonlyArray<[string, RegExp]> = [
    ["Edge", /Edg(?:A|iOS)?\/(\d+)/],
    ["Samsung", /SamsungBrowser\/(\d+)/],
    ["Opera", /OPR\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari/],
  ];
  const family = families.map(([name, pattern]) => [name, pattern.exec(userAgent)?.[1]] as const).find(([, version]) => version);
  const browser = family ? `${family[0]} ${family[1]}` : "Otro navegador";
  return (system ? `${browser} en ${system}` : browser).slice(0, 40);
}
