// Derecho de desistimiento en un presupuesto que se firma: qué hay que decirle
// por escrito al cliente antes de que firme y hasta cuándo puede echarse atrás.
//
// Norma: texto refundido de la Ley General para la Defensa de los Consumidores
// y Usuarios (Real Decreto Legislativo 1/2007), leído el 22/12/2026 en
// https://boe.es/buscar/act.php?id=BOE-A-2007-20555
//  - Art. 3 y 92: contratos con un consumidor (también una comunidad de
//    vecinos) a distancia o fuera del establecimiento del empresario.
//  - Art. 97.1.j, l y n, y 97.4: antes de firmar hay que darle las condiciones,
//    el plazo, el formulario y el recordatorio de la garantía legal; el modelo
//    del anexo I.A, bien rellenado, cumple con lo del desistimiento.
//  - Art. 99: en papel o, si está de acuerdo, en otro soporte duradero; con
//    copia del contrato firmado. Para empezar dentro del plazo, petición
//    expresa del cliente y declaración de que sabe cuándo pierde el derecho.
//  - Art. 102: 14 días naturales; 30 si el empresario fue a su casa sin que lo
//    llamara. Art. 104: en un contrato de servicios, desde que se firma.
//    Los plazos se cuentan como dice el Reglamento (CEE) 1182/71 (considerando 41
//    de la Directiva 2011/83/UE): sin el día de la firma y, si el último cae en
//    sábado, domingo o festivo, hasta el siguiente día laborable.
//  - Art. 105: si no se informa, el plazo acaba 12 meses más tarde.
//  - Art. 108.4 y 5: lo hecho dentro del plazo solo se paga (en proporción) si
//    se informó y el cliente pidió empezar.
// Los textos de `withdrawalNotice` y `withdrawalForm` son los del anexo I (A y
// B) para un contrato de servicios: no se resumen ni se cambian.
//
// Un presupuesto de instalación se trata como contrato de servicios. Si lo
// principal es vender un aparato, el plazo cuenta desde la entrega: la
// pantalla lo dice y esta hoja no vale para eso.

import type { Installer } from "@/lib/documentos/tipos";

/** Enlace a la ley para quien quiera leerla. */
export const CONSUMER_LAW_URL = "https://www.boe.es/buscar/act.php?id=BOE-A-2007-20555#a102";

/** Días naturales que tiene el cliente para desistir. */
export type WithdrawalDays = 14 | 30;

/** Datos de la empresa que tienen que ir en la hoja. */
export interface TraderDetails {
  name: string;
  address: string;
  phone: string;
  email: string;
}

/** Lo que se le entregó y pidió el cliente al firmar. */
export interface BudgetWithdrawal {
  days: WithdrawalDays;
  /** Pidió que el trabajo empiece sin esperar a que acabe el plazo. */
  earlyStart: boolean;
  /** La empresa, tal como salía en la hoja que leyó. */
  trader: TraderDetails;
}

export const EMPTY_TRADER: TraderDetails = { name: "", address: "", phone: "", email: "" };
export const TRADER_LIMITS: Readonly<Record<keyof TraderDetails, number>> = { name: 200, address: 300, phone: 60, email: 200 };
const TRADER_FIELDS = ["name", "address", "phone", "email"] as const satisfies ReadonlyArray<keyof TraderDetails>;

/** 14 o 30 si el cliente puede desistir, 0 si no le toca y null si aún no se ha contestado. */
export function parseWithdrawalDays(value: unknown): WithdrawalDays | 0 | null {
  return value === 0 || value === 14 || value === 30 ? value : null;
}

/** Lee unos datos de empresa de cualquier forma que lleguen; null si no hay ninguno. */
export function parseTrader(value: unknown): TraderDetails | null {
  if (value === null || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  const trader = { ...EMPTY_TRADER };
  for (const field of TRADER_FIELDS) {
    const item = data[field];
    if (typeof item === "string") trader[field] = item.slice(0, TRADER_LIMITS[field]);
  }
  return TRADER_FIELDS.some((field) => trader[field].trim() !== "") ? trader : null;
}

/** Junta los datos de la empresa de varios sitios: cada dato, del primero que lo tenga. */
export function mergeTrader(...sources: ReadonlyArray<Partial<TraderDetails> | null | undefined>): TraderDetails {
  const trader = { ...EMPTY_TRADER };
  for (const field of TRADER_FIELDS) trader[field] = sources.map((source) => source?.[field]?.trim() ?? "").find(Boolean) ?? "";
  return trader;
}

/** La empresa instaladora de una memoria técnica, como emisora del presupuesto. */
export function installerTrader(installer: Pick<Installer, "company" | "address" | "town" | "phone" | "email"> | null | undefined): TraderDetails {
  return mergeTrader(installer && { name: installer.company, address: [installer.address.trim(), installer.town.trim()].filter(Boolean).join(", "), phone: installer.phone, email: installer.email });
}

/** Los datos de la empresa que faltan para que la hoja esté completa. */
export function missingTraderFields(trader: TraderDetails): Array<keyof TraderDetails> {
  return TRADER_FIELDS.filter((field) => trader[field].trim() === "");
}

/** Hueco para escribir a mano lo que falta. */
const BLANK = "______________________";

/** «Empresa, dirección, teléfono y correo», con rayas donde falte algo. */
function traderLine(trader: TraderDetails, fields: ReadonlyArray<keyof TraderDetails>): string {
  const value = (field: keyof TraderDetails) => trader[field].trim() || BLANK;
  const written: Record<keyof TraderDetails, string> = { name: value("name"), address: value("address"), phone: `teléfono ${value("phone")}`, email: `correo electrónico ${value("email")}` };
  return fields.map((field) => written[field]).join(", ");
}

export interface NoticeBlock {
  title: string;
  paragraphs: string[];
}

/** El documento de información del anexo I.A, relleno para un contrato de servicios. */
export function withdrawalNotice(days: WithdrawalDays, trader: TraderDetails): NoticeBlock[] {
  const term = days === 30 ? "treinta" : "catorce";
  return [
    {
      title: "Derecho de desistimiento",
      paragraphs: [
        `Tiene usted derecho a desistir del presente contrato en un plazo de ${term} días naturales sin necesidad de justificación.`,
        `El plazo de desistimiento expirará a los ${term} días naturales del día de la celebración del contrato.`,
        `Para ejercer el derecho de desistimiento, deberá usted notificarnos (${traderLine(trader, TRADER_FIELDS)}) su decisión de desistir del contrato a través de una declaración inequívoca (por ejemplo, una carta enviada por correo postal o correo electrónico). Podrá utilizar el modelo de formulario de desistimiento que figura a continuación, aunque su uso no es obligatorio.`,
        "Para cumplir el plazo de desistimiento, basta con que la comunicación relativa al ejercicio por su parte de este derecho sea enviada antes de que venza el plazo correspondiente.",
      ],
    },
    {
      title: "Consecuencias del desistimiento",
      paragraphs: [
        "En caso de desistimiento por su parte, le devolveremos todos los pagos recibidos de usted, incluidos los gastos de entrega (con la excepción de los gastos adicionales resultantes de la elección por su parte de una modalidad de entrega diferente a la modalidad menos costosa de entrega ordinaria que ofrezcamos) sin ninguna demora indebida y, en todo caso, a más tardar 14 días naturales a partir de la fecha en la que se nos informe de su decisión de desistir del presente contrato. Procederemos a efectuar dicho reembolso utilizando el mismo medio de pago empleado por usted para la transacción inicial, a no ser que haya usted dispuesto expresamente lo contrario; en todo caso, no incurrirá en ningún gasto como consecuencia del reembolso.",
        "Si usted ha solicitado que la prestación de servicios dé comienzo durante el período de desistimiento, nos abonará un importe proporcional a la parte ya prestada del servicio en el momento en que nos haya comunicado su desistimiento, en relación con el objeto total del contrato.",
      ],
    },
  ];
}

/** Recordatorio que pide el artículo 97.1.n. */
export const GUARANTEE_REMINDER = "Le recordamos que los bienes incluidos en este contrato tienen la garantía legal de conformidad.";

/** El formulario del anexo I.B. `service` dice de qué contrato es; las líneas que acaban en dos puntos se rellenan a mano. */
export function withdrawalForm(trader: TraderDetails, service: string): { title: string; note: string; lines: string[]; foot: string } {
  return {
    title: "Modelo de formulario de desistimiento",
    note: "(sólo debe cumplimentar y enviar el presente formulario si desea desistir del contrato)",
    lines: [
      `A la atención de ${traderLine(trader, ["name", "address", "email"])}`,
      `Por la presente le comunico/comunicamos (*) que desisto de mi/desistimos de nuestro (*) contrato de prestación del siguiente servicio: ${service}`,
      "Pedido el/recibido el (*):",
      "Nombre del consumidor y usuario o de los consumidores y usuarios:",
      "Domicilio del consumidor y usuario o de los consumidores y usuarios:",
      "Firma del consumidor y usuario o de los consumidores y usuarios (solo si el presente formulario se presenta en papel):",
      "Fecha:",
    ],
    foot: "(*) Táchese lo que no proceda.",
  };
}

/** Lo que declara el cliente al pedir que se empiece ya (artículo 99.3). */
export const EARLY_START_TEXT =
  "Pido que el trabajo empiece antes de que acabe el plazo de desistimiento. Sé que, si después desisto, pagaré la parte ya hecha, y que cuando el trabajo esté hecho del todo habré perdido el derecho a desistir.";

/** De qué contrato es el formulario: referencia y obra del presupuesto. */
export function contractName(settings: { reference: string; site: string }): string {
  const reference = settings.reference.trim();
  const site = settings.site.trim();
  return `instalación del presupuesto${reference ? ` ${reference}` : ""}${site ? `, en ${site}` : ""}`;
}

/**
 * Último día para desistir (AAAA-MM-DD), sin contar el de la firma. Si cae en
 * sábado o domingo, el lunes; los festivos no los sabe. Vacío si la fecha no se
 * entiende.
 */
export function lastWithdrawalDay(signedAt: string, days: WithdrawalDays): string {
  const signed = new Date(signedAt);
  if (Number.isNaN(signed.getTime())) return "";
  // El día de la firma es el del reloj de quien firma, no el de la hora universal
  const last = new Date(Date.UTC(signed.getFullYear(), signed.getMonth(), signed.getDate() + days));
  const weekday = last.getUTCDay();
  if (weekday === 6 || weekday === 0) last.setUTCDate(last.getUTCDate() + (weekday === 6 ? 2 : 1));
  return last.toISOString().slice(0, 10);
}
