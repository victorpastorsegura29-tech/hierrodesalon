// Desde el navegador: cuenta el uso de la web y avisa de los fallos.
//
// Todo se junta en la memoria de la página y sale de una vez, sin hacer
// esperar a nadie. No se guarda nada en el dispositivo para contar; lo único
// que se mira es si aquí se ha pedido no contar (Privacidad y Tu cuenta).

import { siteConfig } from "@/config/sitio";
import { isLoadError } from "@/lib/errores/carga";
import { cleanMessage, cleanPath, firstPlace, MAX_ERRORS, MAX_EVENTS, type ErrorItem, type UsageEvent, type UsageItem } from "./datos";

export const OPT_OUT_KEY = "instalacalc:no-contar";
const ENDPOINT = "/api/medida";
/** Se espera un poco para mandar varias cosas juntas. */
const SEND_AFTER_MS = 10_000;

const BOT = /bot|crawl|spider|slurp|lighthouse|headless/i;

/** Con los datos de la web bloqueados, solo nombrar `localStorage` ya falla: se lee dentro del `try`. */
export function isOptedOut(storage?: Pick<Storage, "getItem">): boolean {
  try {
    return (storage ?? window.localStorage).getItem(OPT_OUT_KEY) !== null;
  } catch {
    return false;
  }
}

/** Contar o no en este dispositivo. Devuelve false si no se ha podido guardar. */
export function setOptOut(value: boolean, storage?: Pick<Storage, "setItem" | "removeItem">): boolean {
  try {
    const store = storage ?? window.localStorage;
    if (value) store.setItem(OPT_OUT_KEY, "1");
    else store.removeItem(OPT_OUT_KEY);
    return true;
  } catch {
    return false;
  }
}

interface VisitorNavigator {
  webdriver?: boolean;
  userAgent: string;
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
}

/** Solo se cuenta en la web publicada, a personas y a quien no haya pedido lo contrario en su navegador. */
export function countsHere(hostname: string, nav: VisitorNavigator): boolean {
  return (
    hostname === new URL(siteConfig.url).hostname &&
    !nav.webdriver &&
    !BOT.test(nav.userAgent) &&
    nav.doNotTrack !== "1" &&
    nav.globalPrivacyControl !== true
  );
}

let events: UsageItem[] = [];
let errors: ErrorItem[] = [];
let timer: number | null = null;
/** Lo que ya se ha contado desde que se abrió la web, para no repetirlo. */
const seen = new Set<string>();

function enabled(): boolean {
  return typeof window !== "undefined" && countsHere(window.location.hostname, navigator as VisitorNavigator) && !isOptedOut();
}

/** Manda lo pendiente. Sin conexión se queda esperando a que vuelva. */
export function flushMetrics(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  if (events.length + errors.length === 0 || !navigator.onLine) return;
  const body = JSON.stringify({ events, errors });
  events = [];
  errors = [];
  // sendBeacon sale aunque se esté cerrando la página
  if (navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: "application/json" }))) return;
  void fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
}

function schedule(): void {
  if (timer === null) timer = window.setTimeout(flushMetrics, SEND_AFTER_MS);
}

/** Cuenta algo que ha pasado en la página. `ver` y `usar` cuentan una vez por página abierta. */
export function countUse(event: UsageEvent, path?: string): void {
  if (!enabled()) return;
  const item: UsageItem = { event, path: cleanPath(path ?? window.location.pathname) };
  if (event === "ver" || event === "usar") {
    const key = `${event} ${item.path}`;
    if (seen.has(key)) return;
    seen.add(key);
  }
  if (events.length >= MAX_EVENTS) return;
  events.push(item);
  schedule();
}

/** Avisa de un fallo del programa. El mismo fallo en la misma página se manda una vez. */
export function countError(error: unknown): void {
  if (!enabled()) return;
  const { name, message, stack } = (typeof error === "object" && error !== null ? error : { message: String(error) }) as { name?: unknown; message?: unknown; stack?: unknown };
  const item: ErrorItem = {
    kind: isLoadError(error) ? "carga" : "fallo",
    name: typeof name === "string" ? name : "Error",
    message: cleanMessage(message),
    path: cleanPath(window.location.pathname),
    place: firstPlace(stack),
    build: process.env.BUILD_STAMP ?? "",
  };
  const key = `${item.kind} ${item.name} ${item.message} ${item.path}`;
  if (seen.has(key) || errors.length >= MAX_ERRORS) return;
  seen.add(key);
  errors.push(item);
  schedule();
}
