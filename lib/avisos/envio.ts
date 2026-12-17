// Envío de los avisos de la agenda (lo usa functions/api/avisos/enviar.ts).
//
// Cada mañana la base llama a la web con un vale de un solo uso. Aquí se
// comprueba el vale, se leen los avisos que tocan, se manda un correo por
// persona con Resend y se marcan como enviados. Lo que falle se queda
// pendiente: la base lo vuelve a intentar los tres días siguientes.
//
// Claves que se guardan como secretos cifrados en Cloudflare (nunca en el
// código ni en el chat): SUPABASE_SECRET_KEY y RESEND_API_KEY.

import { owner, siteConfig } from "../../config/sitio";
import { supabaseAdmin } from "../pagos/servidor";
import { buildNoticeEmails, type DueReminder, type NoticeEmail } from "./correo";

export interface NoticesEnv {
  SUPABASE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
}

/** Remitente: el mismo buzón que los correos de la cuenta (dominio verificado en Resend). */
export const NOTICES_FROM = `${siteConfig.name} <no-responder@instalacalc.es>`;
/** Correos por llamada a Resend (su máximo). */
export const BATCH_SIZE = 100;
/**
 * Llamadas a otros servicios que se permite una ejecución (Cloudflare corta a
 * las 50 en el plan gratuito). Si no llegan, lo que quede sale al día siguiente.
 */
export const MAX_CALLS = 44;

const TICKET = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTicket(value: unknown): value is string {
  return typeof value === "string" && TICKET.test(value);
}

export interface SendSummary {
  /** Correos enviados (uno por persona). */
  sent: number;
  /** Correos que no han salido y quedan para el siguiente intento. */
  pending: number;
  /** Avisos marcados como enviados. */
  reminders: number;
}

export type SendResult = ({ ok: true } & SendSummary) | { ok: false; error: "vale" };

interface Options {
  fetchImpl?: typeof fetch;
  /** Espera entre reintentos (en las pruebas no se espera). */
  wait?: (ms: number) => Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Manda los avisos de hoy. `ticket` es el vale que dejó la base: si no vale
 * (no existe, ya se usó o ha caducado) no se manda nada.
 */
export async function sendDueNotices(env: Required<NoticesEnv>, ticket: string, options: Options = {}): Promise<SendResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const wait = options.wait ?? sleep;
  let calls = 0;
  const admin = async (fn: string, body: unknown): Promise<unknown> => {
    calls += 1;
    return (await supabaseAdmin(env.SUPABASE_SECRET_KEY, `rpc/${fn}`, { method: "POST", body }, fetchImpl)).json();
  };

  if ((await admin("take_cron_ticket", { p_token: ticket })) !== true) return { ok: false, error: "vale" };

  const rows = await admin("due_reminders", {});
  const emails = buildNoticeEmails(Array.isArray(rows) ? (rows as DueReminder[]) : []);
  const summary: SendSummary = { sent: 0, pending: 0, reminders: 0 };

  /** Manda un grupo de correos de una vez. `retry`: Resend pide ir más despacio. */
  const post = async (group: ReadonlyArray<NoticeEmail>, id: string): Promise<"ok" | "rejected" | "failed"> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (calls >= MAX_CALLS) return "failed";
      calls += 1;
      let response: Response;
      try {
        response = await fetchImpl("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            "Content-Type": "application/json",
            // Si la llamada se repite (un reintento de red), Resend no manda los correos dos veces
            "Idempotency-Key": `avisos/${ticket}/${id}`,
          },
          body: JSON.stringify(
            group.map((email) => ({
              from: NOTICES_FROM,
              to: [email.to],
              subject: email.subject,
              html: email.html,
              text: email.text,
              ...(owner.contactEmail ? { reply_to: owner.contactEmail } : {}),
            })),
          ),
        });
      } catch {
        return "failed";
      }
      if (response.ok) return "ok";
      if (response.status === 429 && attempt === 0) {
        await wait(1500);
        continue;
      }
      // 400 o 422: algo de este grupo no le vale a Resend (una dirección rara). Lo demás son fallos de paso.
      return response.status === 400 || response.status === 422 ? "rejected" : "failed";
    }
    return "failed";
  };

  /** Marca como enviados los avisos de esos correos (con un reintento: si no, mañana saldrían repetidos). */
  const mark = async (group: ReadonlyArray<NoticeEmail>): Promise<void> => {
    const items = group.flatMap((email) => email.keys.map((key) => ({ user_id: email.userId, key })));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const marked = await admin("mark_reminders_sent", { p_items: items });
        summary.reminders += typeof marked === "number" ? marked : items.length;
        return;
      } catch (error) {
        if (attempt === 1) throw error;
        await wait(500);
      }
    }
  };

  /** Manda un grupo; si Resend lo rechaza entero por un correo, lo parte en dos para que salgan los demás. */
  const deliver = async (group: ReadonlyArray<NoticeEmail>, id: string): Promise<void> => {
    // Hace falta sitio para mandar y para marcar
    if (calls + 2 > MAX_CALLS) {
      summary.pending += group.length;
      return;
    }
    const outcome = await post(group, id);
    if (outcome === "ok") {
      await mark(group);
      summary.sent += group.length;
    } else if (outcome === "rejected" && group.length > 1) {
      const half = Math.ceil(group.length / 2);
      await deliver(group.slice(0, half), `${id}a`);
      await deliver(group.slice(half), `${id}b`);
    } else {
      summary.pending += group.length;
    }
  };

  for (let start = 0; start < emails.length; start += BATCH_SIZE) {
    await deliver(emails.slice(start, start + BATCH_SIZE), String(start / BATCH_SIZE));
  }
  return { ok: true, ...summary };
}
