// Lo que se hace cada noche (lo usa functions/api/diaria.ts): guardar la copia
// de la base fuera de Supabase y avisar al titular de los fallos nuevos.
//
// La base llama a la web con un vale de un solo uso
// (supabase/migrations/0014_copias.sql). Si la copia falla, se avisa por correo:
// una copia que deja de hacerse en silencio es como no tenerla.

import { siteConfig } from "../../config/sitio";
import { emailPage, escapeHtml, plain } from "../avisos/correo";
import { NOTICES_FROM } from "../avisos/envio";
import { supabaseAdmin } from "../pagos/servidor";

/** Lo mínimo que se usa del almacén KV de Cloudflare. */
export interface BackupStore {
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface DailyEnv {
  SUPABASE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  /** Almacén KV de las copias (enlace COPIAS del proyecto de Pages, con los datos en la Unión Europea). */
  COPIAS?: BackupStore;
}

/** Días que se guarda cada copia. Lo dice la página de privacidad: cambiar los dos sitios a la vez. */
export const BACKUP_DAYS = 30;
/** Cada valor de KV admite hasta 25 MiB. Se avisa antes de llegar. */
export const MAX_BACKUP_BYTES = 24 * 1024 * 1024;

export interface PendingError {
  fingerprint: string;
  name: string;
  message: string;
  path: string;
  place: string;
  build: string;
  browser: string;
  hits: number;
  last_seen: string;
}

export type DailyResult =
  | { ok: false; error: "vale" }
  | { ok: true; backup: { key: string; bytes: number } | null; backupError: string | null; notified: number };

/** Nombre de la copia: por día y en hora UTC, para que ordenarlas por nombre sea ordenarlas por fecha. */
export function backupKey(now: Date): string {
  return `copia/${now.toISOString().slice(0, 10)}.json`;
}

/** ¿Está entera? La base escribe «completa» en último lugar: si no está, el texto llegó cortado. */
export function isWholeBackup(text: string): boolean {
  return /^\s*\{\s*"formato"\s*:\s*1\b/.test(text) && /"completa"\s*:\s*true\s*\}\s*$/.test(text);
}

export interface OwnerEmail {
  subject: string;
  html: string;
  text: string;
}

const P = 'style="margin:0 0 16px 0;font-size:16px;line-height:1.5;"';

/** Correo al titular, con el aspecto de los demás. */
export function ownerEmail(subject: string, title: string, paragraphs: ReadonlyArray<string>): OwnerEmail {
  return {
    subject: plain(subject).slice(0, 150),
    html: emailPage(title, paragraphs.map((paragraph) => `        <p ${P}>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`).join("\n")),
    text: [title, ...paragraphs, `${siteConfig.name} · ${siteConfig.url}`].join("\n\n"),
  };
}

const PANEL = `Lo tienes con más detalle en ${siteConfig.url}/cuenta, en Administración.`;

export function backupFailedEmail(reason: string): OwnerEmail {
  return ownerEmail("La copia de seguridad de hoy no se ha hecho", "La copia de hoy no se ha hecho", [
    "La copia diaria de la base de datos ha fallado. Las de los días anteriores siguen guardadas y mañana se vuelve a intentar.",
    `Motivo: ${plain(reason).slice(0, 300)}`,
    PANEL,
  ]);
}

export function errorsEmail(errors: ReadonlyArray<PendingError>): OwnerEmail {
  const one = errors.length === 1;
  return ownerEmail(one ? "Un fallo nuevo en la web" : `${errors.length} fallos nuevos en la web`, one ? "Ha salido un fallo nuevo" : `Han salido ${errors.length} fallos nuevos`, [
    "A alguien le ha fallado algo al usar la web. De cada fallo solo se avisa una vez.",
    ...errors.map((error) =>
      [
        `${error.path}: ${error.name}${error.message ? `. ${error.message}` : ""}`,
        [error.hits === 1 ? "1 vez" : `${error.hits} veces`, error.browser, error.place, error.build ? `versión ${error.build}` : ""].filter(Boolean).join(" · "),
      ]
        .map(plain)
        .join("\n"),
    ),
    PANEL,
  ]);
}

/** Desistimientos cuyos correos no han salido en un día: ya no se reintentan solos. */
export function withdrawalsEmail(count: number): OwnerEmail {
  const one = count === 1;
  return ownerEmail("Desistimientos sin confirmar al cliente", one ? "Hay un desistimiento sin confirmar" : `Hay ${count} desistimientos sin confirmar`, [
    `${one ? "Un cliente ha" : "Varios clientes han"} desistido de su compra y el correo de confirmación no ha salido. Hay que contestar a mano, y el plazo para devolver el dinero es de 14 días desde que lo ${one ? "pidió" : "pidieron"}.`,
    "Está en Supabase, tabla «withdrawals», en las filas con «emailed_at» vacío. Cuando contestes, pon ahí la fecha y este aviso deja de llegar.",
    PANEL,
  ]);
}

export async function sendToOwner(env: Pick<DailyEnv, "RESEND_API_KEY">, to: string | null, email: OwnerEmail, idempotencyKey: string, fetchImpl: typeof fetch): Promise<boolean> {
  if (!env.RESEND_API_KEY || !to) return false;
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from: NOTICES_FROM, to: [to], subject: email.subject, html: email.html, text: email.text }),
    });
    if (!response.ok) console.error("diaria: Resend", response.status);
    return response.ok;
  } catch (error) {
    console.error("diaria: Resend", error);
    return false;
  }
}

/**
 * La web no ha podido ni entrar en la base (clave cambiada, base parada): hoy no
 * hay copia. Un correo al día como mucho, aunque se llame muchas veces.
 */
export function notifyNoAccess(env: DailyEnv, { to, now = new Date(), fetchImpl = fetch }: Options): Promise<boolean> {
  return sendToOwner(env, to, backupFailedEmail("la web no ha podido entrar en la base de datos"), `diaria/${now.toISOString().slice(0, 10)}/copia`, fetchImpl);
}

interface Options {
  /** Correo del titular (config/sitio.ts). */
  to: string | null;
  now?: Date;
  fetchImpl?: typeof fetch;
}

export async function runDaily(env: DailyEnv & { SUPABASE_SECRET_KEY: string }, ticket: string, { to, now = new Date(), fetchImpl = fetch }: Options): Promise<DailyResult> {
  const rpc = (fn: string, body: unknown) => supabaseAdmin(env.SUPABASE_SECRET_KEY, `rpc/${fn}`, { method: "POST", body }, fetchImpl);

  if ((await (await rpc("take_cron_ticket", { p_token: ticket })).json()) !== true) return { ok: false, error: "vale" };
  const day = now.toISOString().slice(0, 10);

  let backup: { key: string; bytes: number } | null = null;
  let backupError: string | null = null;
  try {
    if (!env.COPIAS) throw new Error("falta el almacén COPIAS en Cloudflare");
    const text = await (await rpc("backup_snapshot", {})).text();
    if (!isWholeBackup(text)) throw new Error("la base ha devuelto la copia cortada");
    const bytes = new TextEncoder().encode(text).length;
    if (bytes > MAX_BACKUP_BYTES) throw new Error(`la copia ocupa ${Math.round(bytes / 1024 / 1024)} MB y ya no cabe en el almacén`);
    const key = backupKey(now);
    await env.COPIAS.put(key, text, { expirationTtl: BACKUP_DAYS * 24 * 60 * 60 });
    backup = { key, bytes };
    await rpc("backup_done", { p_key: key, p_bytes: bytes });
  } catch (error) {
    console.error("diaria: copia", error);
    // Si ya está guardada, lo que ha fallado es apuntarla: la copia vale
    if (!backup) {
      backupError = error instanceof Error ? error.message : String(error);
      await sendToOwner(env, to, backupFailedEmail(backupError), `diaria/${day}/copia`, fetchImpl);
    }
  }

  let notified = 0;
  try {
    const rows = (await (await rpc("errors_to_notify", {})).json()) as unknown;
    const errors = Array.isArray(rows) ? (rows as PendingError[]) : [];
    if (errors.length > 0 && (await sendToOwner(env, to, errorsEmail(errors), `diaria/${day}/fallos`, fetchImpl))) {
      await rpc("errors_notified", { p_fingerprints: errors.map((error) => error.fingerprint) });
      notified = errors.length;
    }
  } catch (error) {
    console.error("diaria: fallos", error);
  }

  try {
    const unsent = (await (await rpc("withdrawals_unsent", {})).json()) as unknown;
    if (typeof unsent === "number" && unsent > 0) await sendToOwner(env, to, withdrawalsEmail(unsent), `diaria/${day}/desistimientos`, fetchImpl);
  } catch (error) {
    console.error("diaria: desistimientos", error);
  }

  return { ok: true, backup, backupError, notified };
}
