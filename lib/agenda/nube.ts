// La agenda en la cuenta (Pro): la misma en todos los dispositivos.
//
// La agenda de este dispositivo sigue siendo la que usa la página, así que
// funciona igual sin cobertura. Aquí se pone de acuerdo con la de la cuenta:
// se guarda aparte la última versión que las dos tenían en común (`base`) y,
// cuando las dos han cambiado, se juntan los cambios (lib/agenda/fusion.ts).
// La cuenta solo acepta un guardado si parte de la versión que tiene, así que
// dos dispositivos a la vez no se pisan: el segundo baja, junta y reintenta.

import { storedUser } from "@/lib/cuentas/sesion-local";
import { CloudError, EXPECT_NONE, cloud, stamp, type CloudApi } from "@/lib/nube/api";
import { isoAt } from "@/lib/nube/fusion";
import { parseAgenda, parseAgendaValue, saveAgenda, STORAGE_KEY } from "./almacen";
import { isBlankAgenda, mergeAgenda, sameValue } from "./fusion";
import { emptyAgenda, type AgendaData } from "./tipos";

/** Dónde se apunta con qué cuenta se guarda la agenda y cuál es la última versión común. */
export const AGENDA_SYNC_KEY = "instalacalc:agenda:nube:v1";
/** Aviso (en `window`) de que la agenda de este dispositivo ha cambiado al ponerse de acuerdo con la cuenta. */
export const AGENDA_SYNC_EVENT = "instalacalc:agenda:nube";

/** Tope de la cuenta para la agenda (2 MB en la base); aquí se deja margen. */
const MAX_BYTES = 1_800_000;
/** Vueltas como mucho si otro dispositivo guarda a la vez. */
const MAX_ROUNDS = 3;

interface Meta {
  /** Cuenta con la que se guarda la agenda de este dispositivo. */
  owner: string | null;
  /** Última versión que este dispositivo y la cuenta tenían igual. */
  base: AgendaData | null;
  /** Fecha de esa versión en la cuenta. */
  baseAt: string | null;
}

const NO_META: Meta = { owner: null, base: null, baseAt: null };

function readMeta(): Meta {
  try {
    const parsed = JSON.parse(localStorage.getItem(AGENDA_SYNC_KEY) ?? "null") as { owner?: unknown; base?: unknown; baseAt?: unknown } | null;
    if (!parsed || typeof parsed !== "object") return NO_META;
    const owner = typeof parsed.owner === "string" && parsed.owner !== "" ? parsed.owner : null;
    const base = parsed.base === null || parsed.base === undefined ? null : parseAgendaValue(parsed.base);
    // Sin versión común que se pueda leer, se empieza como la primera vez (se suman las dos agendas)
    if (!base || !base.ok || typeof parsed.baseAt !== "string") return { owner, base: null, baseAt: null };
    return { owner, base: base.data, baseAt: isoAt(parsed.baseAt) };
  } catch {
    return NO_META;
  }
}

function writeMeta(meta: Meta): void {
  try {
    localStorage.setItem(AGENDA_SYNC_KEY, JSON.stringify(meta));
  } catch {
    // Sin sitio: la próxima vez se vuelve a comparar con lo último que se pudo apuntar
  }
}

/** La agenda de este dispositivo; null si está dañada o no se puede leer (entonces no se toca nada). */
function readLocal(): AgendaData | null {
  let text: string | null;
  try {
    text = localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (text === null || text === "") return emptyAgenda();
  const result = parseAgenda(text);
  return result.ok ? result.data : null;
}

/**
 * Olvida la última versión común con la cuenta. Se llama cuando la agenda de
 * este dispositivo no se ha podido leer: lo que se apunte a partir de ahí se
 * SUMA a la de la cuenta, en vez de contar como que se borró todo lo demás.
 */
export function forgetAgendaBase(): void {
  const meta = readMeta();
  if (meta.base !== null || meta.baseAt !== null) writeMeta({ owner: meta.owner, base: null, baseAt: null });
}

/** Cuenta con la que se guarda la agenda de este dispositivo (null si con ninguna todavía). */
export function agendaOwner(): string | null {
  return readMeta().owner;
}

export type AgendaSyncStatus =
  /** La agenda de este dispositivo y la de la cuenta son la misma. */
  | "synced"
  /** Nadie ha entrado. */
  | "guest"
  /** El plan no guarda la agenda en la cuenta: los cambios se quedan en este dispositivo. */
  | "local"
  | "offline"
  | "error"
  /** Pesa demasiado para la cuenta. */
  | "size"
  /** La agenda de este dispositivo se guardó con otra cuenta: no se mezcla sola. */
  | "other-account";

export interface AgendaSyncOutcome {
  status: AgendaSyncStatus;
  /** La agenda de este dispositivo ha cambiado (ha llegado algo de la cuenta). */
  changed: boolean;
}

export interface AgendaSyncOptions {
  api?: CloudApi;
  /** ¿El plan deja guardar la agenda en la cuenta? (La base lo vuelve a comprobar.) */
  canStore: boolean;
  /** Usar con esta cuenta la agenda que había en el dispositivo, aunque fuera de otra. */
  adopt?: boolean;
}

/** Una vuelta de sincronización de la agenda. No lanza errores: el resultado dice qué ha pasado. */
export async function syncAgenda(options: AgendaSyncOptions): Promise<AgendaSyncOutcome> {
  const user = storedUser();
  if (!user) return { status: "guest", changed: false };
  const api = options.api ?? cloud();

  let changed = false;
  // Hay un cambio en el dispositivo del que la página aún no se ha enterado
  let unannounced = false;
  const announce = () => {
    unannounced = false;
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(AGENDA_SYNC_EVENT));
  };
  const finish = (status: AgendaSyncStatus): AgendaSyncOutcome => {
    if (unannounced) announce();
    return { status, changed };
  };

  const start = readLocal();
  // Dañada: no se sabe qué había, así que nada de lo que falte cuenta como borrado
  if (!start) forgetAgendaBase();
  const before = readMeta();
  if (before.owner !== user.id) {
    if (before.owner !== null && !start) return finish("error");
    // Una agenda con datos que se guardó con otra cuenta no se mezcla si la persona no lo pide
    if (before.owner !== null && start && !isBlankAgenda(start) && !options.adopt) return finish("other-account");
    writeMeta({ owner: user.id, base: null, baseAt: null });
  }

  try {
    let uploaded = false;
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const entry = (await api.manifest("agenda")).find((item) => item.id === "agenda" && !item.deleted) ?? null;
      if (storedUser()?.id !== user.id) return finish("guest");

      let incoming: AgendaData | null = null;
      let incomingAt: string | null = null;
      if (entry && isoAt(entry.at) !== readMeta().baseAt) {
        const [doc] = await api.get("agenda", ["agenda"]);
        if (storedUser()?.id !== user.id) return finish("guest");
        const parsed = doc && !doc.deleted ? parseAgendaValue(doc.data) : null;
        // Algo que esta versión de la web no sabe leer: no se toca ni lo de aquí ni lo de la cuenta
        if (!doc || !parsed || !parsed.ok) return finish("error");
        incoming = parsed.data;
        incomingAt = isoAt(doc.at);
      }

      // Se decide sobre lo que haya AHORA en el dispositivo: mientras tanto se puede haber apuntado algo
      const local = readLocal();
      const meta = readMeta();
      if (meta.owner !== user.id) return finish("other-account");
      if (!local) {
        // La de este dispositivo está dañada: si la cuenta tiene una, se recupera de ahí
        if (incoming === null || incomingAt === null || !saveAgenda(localStorage, incoming)) return finish("error");
        changed = true;
        unannounced = true;
        writeMeta({ owner: user.id, base: incoming, baseAt: incomingAt });
        return finish("synced");
      }

      let next = local;
      let base = meta.base;
      let baseAt = meta.baseAt;
      if (incoming !== null && incomingAt !== null) {
        const dirty = base ? !sameValue(local, base) : !isBlankAgenda(local);
        next = dirty ? mergeAgenda(base, local, incoming) : incoming;
        if (!sameValue(next, local)) {
          if (!saveAgenda(localStorage, next)) return finish("error");
          changed = true;
          // La página se entera YA, antes de subir nada: si se apunta algo
          // mientras se sube, parte de la agenda ya juntada y no de la vieja
          // (si no, lo que llegó de otro dispositivo se perdería al guardar).
          announce();
        }
        base = incoming;
        baseAt = incomingAt;
        writeMeta({ owner: user.id, base, baseAt });
      } else if (!entry && baseAt !== null) {
        // En la cuenta ya no hay agenda: se trata como si nunca se hubiera guardado
        base = null;
        baseAt = null;
        writeMeta({ owner: user.id, base, baseAt });
      }

      const pending = base ? !sameValue(next, base) : !isBlankAgenda(next);
      if (!pending) return finish("synced");
      if (!options.canStore) return finish("local");
      if (new TextEncoder().encode(JSON.stringify(next)).length > MAX_BYTES) return finish("size");

      const result = await api.put("agenda", "agenda", next, stamp(baseAt), { expected: baseAt ?? EXPECT_NONE });
      if (storedUser()?.id !== user.id) return finish("guest");
      if (result.ok) {
        uploaded = true;
        writeMeta({ owner: user.id, base: next, baseAt: isoAt(result.at) });
        // Si mientras se guardaba se ha apuntado algo más, se manda en otra vuelta
        const after = readLocal();
        if (after && !sameValue(after, next)) continue;
        return finish("synced");
      }
      if (result.reason === "plan") return finish("local");
      if (result.reason === "size" || result.reason === "full") return finish("size");
      // Otro dispositivo ha guardado a la vez: se baja lo suyo, se junta y se reintenta
      if (result.reason !== "conflict" && result.reason !== "stale") return finish("error");
      uploaded = false;
    }
    // Sigue habiendo cambios después de varias vueltas: se mandan en la siguiente
    return finish(uploaded ? "synced" : "error");
  } catch (error) {
    if (error instanceof CloudError && error.code === "guest") return finish("guest");
    return finish(error instanceof CloudError && error.code === "offline" ? "offline" : "error");
  }
}
