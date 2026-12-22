// Lado del servidor de /desistir (functions/api/desistir.ts y
// functions/api/desistir/pendientes.ts): apunta la declaración en la base y
// manda los dos correos con Resend.
//
// Primero se apunta y después se escribe: si un correo falla, la declaración ya
// consta con su hora y la base lo reintenta (0011_desistimientos.sql).
//
// Claves que se guardan como secretos cifrados en Cloudflare: SUPABASE_SECRET_KEY
// y RESEND_API_KEY.

import { NOTICES_FROM } from "../avisos/envio";
import { ipFingerprint } from "../informes/verificacion";
import { supabaseAdmin } from "../pagos/servidor";
import { ownerEmail, receiptEmail, type OutgoingEmail } from "./correo";
import { isUuid, parseDeclaration, type Withdrawal } from "./datos";

export interface WithdrawalEnv {
  SUPABASE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
}

type Keys = Required<WithdrawalEnv>;

/** Tamaño máximo de la petición: un nombre, dos correos y poco más. */
export const MAX_BODY_BYTES = 4096;

export type SubmitOutcome =
  | { ok: true; id: string; submittedAt: string; receiptSent: boolean }
  | { ok: false; status: number; error: "peticion" | "muchos" | "base"; message?: string };

interface Options {
  fetchImpl?: typeof fetch;
  now?: Date;
}

/** Manda un correo. `key` evita que un reintento lo mande dos veces. */
async function send(resendKey: string, email: OutgoingEmail, key: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({
        from: NOTICES_FROM,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      }),
    });
    if (!response.ok) console.error("desistir: Resend", response.status);
    return response.ok;
  } catch {
    return false;
  }
}

/** Manda el acuse y el aviso al titular, y lo apunta si han salido los dos. */
async function deliver(env: Keys, withdrawal: Withdrawal, fetchImpl: typeof fetch): Promise<{ receipt: boolean; all: boolean }> {
  const notice = ownerEmail(withdrawal);
  const [receipt, owner] = await Promise.all([
    send(env.RESEND_API_KEY, receiptEmail(withdrawal), `desistir/${withdrawal.id}/acuse`, fetchImpl),
    notice ? send(env.RESEND_API_KEY, notice, `desistir/${withdrawal.id}/titular`, fetchImpl) : true,
  ]);
  const all = receipt && owner;
  if (all) {
    // Si esto falla solo se repite el envío, y Resend no manda dos veces lo mismo.
    await supabaseAdmin(env.SUPABASE_SECRET_KEY, "rpc/withdrawal_emailed", { method: "POST", body: { p_id: withdrawal.id } }, fetchImpl).catch(() => {
      console.error("desistir: no se ha podido apuntar el envío");
    });
  }
  return { receipt, all };
}

/** Presenta una declaración de desistimiento. */
export async function submitWithdrawal(env: Keys, request: Request, raw: string, options: Options = {}): Promise<SubmitOutcome> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, status: 400, error: "peticion" };
  }
  const id = (body as { id?: unknown } | null)?.id;
  if (!isUuid(id)) return { ok: false, status: 400, error: "peticion" };
  const parsed = parseDeclaration(body, now);
  if (!parsed.ok) return { ok: false, status: 400, error: "peticion", message: parsed.error };

  const { name, contract, purchasedOn, accountEmail, receiptEmail: receiptTo } = parsed.value;
  const ip = request.headers.get("CF-Connecting-IP");
  let answer: { ok?: boolean; withdrawal?: Withdrawal };
  try {
    const response = await supabaseAdmin(
      env.SUPABASE_SECRET_KEY,
      "rpc/withdrawal_add",
      {
        method: "POST",
        body: {
          p_id: id,
          p_name: name,
          p_contract: contract,
          p_purchased_on: purchasedOn,
          p_account_email: accountEmail,
          p_receipt_email: receiptTo,
          p_ip_hash: ip ? await ipFingerprint(ip, now.toISOString().slice(0, 10)) : null,
        },
      },
      fetchImpl,
    );
    answer = (await response.json()) as typeof answer;
  } catch (error) {
    console.error("desistir: la base no responde", error);
    return { ok: false, status: 502, error: "base" };
  }
  if (!answer.ok || !answer.withdrawal) return { ok: false, status: 429, error: "muchos" };

  const { receipt } = await deliver(env, answer.withdrawal, fetchImpl);
  return { ok: true, id: answer.withdrawal.id, submittedAt: answer.withdrawal.submittedAt, receiptSent: receipt };
}

/** Vuelve a mandar los correos que no salieron. Null si el vale no es bueno. */
export async function retryWithdrawals(env: Keys, ticket: string, options: Options = {}): Promise<{ sent: number; pending: number } | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const admin = async (fn: string, body: unknown): Promise<unknown> =>
    (await supabaseAdmin(env.SUPABASE_SECRET_KEY, `rpc/${fn}`, { method: "POST", body }, fetchImpl)).json();

  if ((await admin("take_cron_ticket", { p_token: ticket })) !== true) return null;
  const rows = await admin("withdrawals_pending", {});
  const summary = { sent: 0, pending: 0 };
  for (const withdrawal of Array.isArray(rows) ? (rows as Withdrawal[]) : []) {
    const { all } = await deliver(env, withdrawal, fetchImpl);
    if (all) summary.sent += 1;
    else summary.pending += 1;
  }
  return summary;
}
