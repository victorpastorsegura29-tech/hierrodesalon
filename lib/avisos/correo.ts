// El correo con los avisos de la agenda: uno por persona y día, con todo lo
// que le toca. Texto y HTML se montan aquí, sin plantillas externas, con el
// mismo aspecto que los correos de la cuenta (supabase/correos/).
//
// Los títulos y detalles los escribió el instalador en su agenda (nombre del
// cliente, dirección): se escapan siempre antes de meterlos en el HTML.

import { owner, siteConfig } from "../../config/sitio";

/** Un aviso que toca mandar hoy (fila de la función `due_reminders` de la base). */
export interface DueReminder {
  user_id: string;
  email: string;
  key: string;
  send_on: string;
  kind: string;
  title: string;
  detail: string;
}

/** Un correo listo para mandar, con los avisos que lleva dentro. */
export interface NoticeEmail {
  userId: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Claves de los avisos incluidos, para marcarlos como enviados. */
  keys: string[];
}

/** Avisos que se detallan en un correo; el resto se cuenta al final. */
export const MAX_LISTED = 40;

const AGENDA_URL = `${siteConfig.url}/agenda`;
const LOGO_URL = `${siteConfig.url}/correo/logo-instalacalc.png`;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Un texto de una sola línea, sin caracteres de control (no se puede colar una cabecera en el asunto). */
export function plain(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

/** El marco de todos los correos (logo, título y pie). `body` es HTML ya escapado. */
export function emailPage(title: string, body: string): string {
  const contact = owner.contactEmail ?? "";
  return `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:0;background:#F4F5F0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5F0;">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #DFE1D8;border-radius:12px;">
      <tr><td style="padding:28px 32px 8px 32px;">
        <a href="${siteConfig.url}" style="text-decoration:none;"><img src="${LOGO_URL}" width="159" height="36" alt="${escapeHtml(siteConfig.name)}" style="display:block;border:0;width:159px;height:36px;"></a>
      </td></tr>
      <tr><td style="padding:16px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;color:#0E1110;">
        <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;">${escapeHtml(title)}</h1>
${body}
      </td></tr>
      <tr><td style="padding:24px 32px 28px 32px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#5B6159;">
        <hr style="border:0;border-top:1px solid #DFE1D8;margin:0 0 16px 0;">
        ${escapeHtml(siteConfig.name)} · <a href="${siteConfig.url}" style="color:#5B6159;">${siteConfig.url.replace(/^https?:\/\//, "")}</a>${contact ? ` · Dudas: <a href="mailto:${contact}" style="color:#5B6159;">${contact}</a>` : ""}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

function subjectFor(reminders: ReadonlyArray<DueReminder>): string {
  if (reminders.length === 1) return plain(reminders[0].title).slice(0, 150) || "Aviso de tu agenda";
  return `Tienes ${reminders.length} avisos de tu agenda`;
}

/** El correo de una persona con sus avisos de hoy. */
export function buildNoticeEmail(userId: string, to: string, reminders: ReadonlyArray<DueReminder>): NoticeEmail {
  const listed = reminders.slice(0, MAX_LISTED);
  const more = reminders.length - listed.length;
  const contact = owner.contactEmail ?? "";
  const intro = reminders.length === 1 ? "Esto se acerca en tu agenda:" : "Esto es lo que se acerca en tu agenda:";
  const moreLine = more > 0 ? `Y ${more} más: están todos en tu agenda.` : "";
  const why = `Recibes este correo porque activaste los avisos por correo en tu agenda de ${siteConfig.name}. Para dejar de recibirlos, desactívalos en la agenda, en «Ajustes y copia de seguridad».`;

  const items = listed
    .map(
      (reminder) =>
        `<tr><td style="padding:12px 16px;border:1px solid #DFE1D8;border-radius:8px;font-family:Arial,Helvetica,sans-serif;color:#0E1110;">` +
        `<p style="margin:0;font-size:16px;line-height:1.4;font-weight:bold;">${escapeHtml(plain(reminder.title))}</p>` +
        (plain(reminder.detail) ? `<p style="margin:4px 0 0 0;font-size:15px;line-height:1.5;color:#3C423B;">${escapeHtml(plain(reminder.detail))}</p>` : "") +
        `</td></tr><tr><td style="height:8px;line-height:8px;font-size:0;">&nbsp;</td></tr>`,
    )
    .join("");

  const html = emailPage(
    "Avisos de tu agenda",
    `        <p style="margin:0 0 16px 0;font-size:16px;line-height:1.5;">${intro}</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">${items}</table>
        ${moreLine ? `<p style="margin:8px 0 0 0;font-size:15px;line-height:1.5;">${moreLine}</p>` : ""}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr><td style="border-radius:8px;background:#0E1110;">
          <a href="${AGENDA_URL}" style="display:inline-block;padding:14px 24px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#FFFFFF;text-decoration:none;border-radius:8px;">Abrir la agenda</a>
        </td></tr></table>
        <p style="margin:24px 0 0 0;font-size:14px;line-height:1.5;color:#5B6159;">${escapeHtml(why)}</p>`,
  );

  const text = [
    "Avisos de tu agenda",
    "",
    intro,
    "",
    ...listed.flatMap((reminder) => [`- ${plain(reminder.title)}`, ...(plain(reminder.detail) ? [`  ${plain(reminder.detail)}`] : []), ""]),
    ...(moreLine ? [moreLine, ""] : []),
    `Abrir la agenda: ${AGENDA_URL}`,
    "",
    why,
    "",
    `${siteConfig.name} · ${siteConfig.url}${contact ? ` · Dudas: ${contact}` : ""}`,
  ].join("\n");

  return { userId, to, subject: subjectFor(reminders), html, text, keys: reminders.map((reminder) => reminder.key) };
}

/** Un correo por persona con todos sus avisos, en el orden en que llegan. */
export function buildNoticeEmails(rows: ReadonlyArray<DueReminder>): NoticeEmail[] {
  const byUser = new Map<string, DueReminder[]>();
  for (const row of rows) {
    if (!row || typeof row.user_id !== "string" || typeof row.email !== "string" || typeof row.key !== "string") continue;
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(row.email)) continue;
    const list = byUser.get(row.user_id) ?? [];
    list.push({ ...row, title: typeof row.title === "string" ? row.title : "", detail: typeof row.detail === "string" ? row.detail : "" });
    byUser.set(row.user_id, list);
  }
  return [...byUser.entries()].map(([userId, reminders]) => buildNoticeEmail(userId, reminders[0].email, reminders));
}
