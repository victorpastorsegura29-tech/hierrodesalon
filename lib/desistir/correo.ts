// Los dos correos de un desistimiento: el acuse de recibo para quien desiste
// (artículo 106 bis.4: contenido, fecha y hora) y el aviso al titular de la web,
// con lo que tiene que hacer y hasta cuándo.
//
// Lo escrito en el formulario se escapa siempre antes de meterlo en el HTML.
// El mismo desistimiento da siempre el mismo correo: así, si se repite el
// envío, Resend reconoce que ya salió.

import { owner, siteConfig } from "../../config/sitio";
import { emailPage, escapeHtml, plain } from "../avisos/correo";
import { contractLabel, declarationRows, declarationSentence, reference, refundDeadline, submittedText, type Withdrawal } from "./datos";

export interface OutgoingEmail {
  to: string;
  replyTo: string | null;
  subject: string;
  html: string;
  text: string;
}

const P = 'style="margin:0 0 16px 0;font-size:16px;line-height:1.5;"';

function paragraph(text: string): string {
  return `        <p ${P}>${escapeHtml(text)}</p>`;
}

function rowsHtml(rows: ReadonlyArray<{ label: string; value: string }>): string {
  const cells = rows
    .map(
      (row) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #DFE1D8;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#0E1110;"><span style="color:#5B6159;">${escapeHtml(row.label)}</span><br><strong style="word-break:break-word;">${escapeHtml(plain(row.value))}</strong></td></tr>`,
    )
    .join("");
  return `        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px 0;">${cells}</table>`;
}

function rowsText(rows: ReadonlyArray<{ label: string; value: string }>): string {
  return rows.map((row) => `${row.label}: ${plain(row.value)}`).join("\n");
}

function build(to: string, replyTo: string | null, subject: string, title: string, parts: ReadonlyArray<string | Array<{ label: string; value: string }>>): OutgoingEmail {
  return {
    to,
    replyTo,
    subject: plain(subject),
    html: emailPage(title, parts.map((part) => (typeof part === "string" ? paragraph(part) : rowsHtml(part))).join("\n")),
    text: [title, ...parts.map((part) => (typeof part === "string" ? part : rowsText(part))), `${siteConfig.name} · ${siteConfig.url}`].join("\n\n"),
  };
}

/** Lo que se descuenta, según lo comprado (igual que en /condiciones). */
export function refundRule(contract: Withdrawal["contract"]): string {
  return contract === "packs"
    ? "Te devolvemos los documentos que no hayas usado; los ya descargados no se devuelven."
    : "Te devolvemos lo pagado menos la parte de los días que el plan ha estado en marcha, y no se te vuelve a cobrar.";
}

/** El acuse de recibo. */
export function receiptEmail(withdrawal: Withdrawal): OutgoingEmail {
  return build(
    withdrawal.receiptEmail,
    owner.contactEmail,
    `Hemos recibido tu desistimiento (${reference(withdrawal.id)})`,
    "Hemos recibido tu desistimiento",
    [
      "Este correo es tu justificante. Guárdalo.",
      [{ label: "Presentado el", value: submittedText(withdrawal.submittedAt) }, { label: "Referencia", value: reference(withdrawal.id) }],
      "Lo que nos has comunicado:",
      declarationSentence(withdrawal),
      declarationRows(withdrawal),
      `Qué pasa ahora: comprobamos la compra y, si estás dentro del plazo, te devolvemos el dinero como muy tarde el ${refundDeadline(withdrawal.submittedAt)}, por el mismo medio con el que pagaste. ${refundRule(withdrawal.contract)} No tienes que hacer nada más.`,
      "Si no has sido tú, contesta a este correo y lo paramos.",
    ],
  );
}

/** El aviso al titular. Null si la web no tiene correo de contacto. */
export function ownerEmail(withdrawal: Withdrawal): OutgoingEmail | null {
  if (!owner.contactEmail) return null;
  const pack = withdrawal.contract === "packs";
  return build(
    owner.contactEmail,
    withdrawal.receiptEmail,
    `Desistimiento de ${contractLabel(withdrawal.contract)}: contestar antes del ${refundDeadline(withdrawal.submittedAt)}`,
    "Alguien ha desistido de una compra",
    [
      [
        { label: "Presentado el", value: submittedText(withdrawal.submittedAt) },
        { label: "Último día para devolver el dinero", value: refundDeadline(withdrawal.submittedAt) },
        { label: "Referencia", value: reference(withdrawal.id) },
        ...declarationRows(withdrawal),
      ],
      ...(withdrawal.accountEmail !== withdrawal.receiptEmail
        ? ["Ojo: el justificante va a un correo distinto del de la cuenta. Antes de cancelar o devolver nada, escribe al correo de la cuenta para confirmar que es la misma persona."]
        : []),
      "1. Busca en Stripe el correo de la cuenta y mira la compra y su fecha. Un particular tiene 14 días naturales; si compró como autónomo o empresa, 7 días y sin haberlo usado.",
      pack
        ? "2. Si está en plazo, devuelve en Stripe la parte de los documentos sin usar. La web los quita sola de su cuenta."
        : "2. Si está en plazo, cancela en Stripe la suscripción en el momento (no al final del periodo) y devuelve lo pagado menos la parte de los días usados.",
      "3. Contesta a este correo para decirle lo que has hecho: la respuesta le llega a esa persona. Si no le corresponde, explícale por qué.",
      "La web no devuelve dinero ni cancela nada por su cuenta. A quien desiste ya le mandamos su justificante.",
    ],
  );
}
