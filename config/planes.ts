// Planes y precios. Los importes llevan el IVA incluido. Se cambian SOLO en
// este archivo (y en Stripe cuando se conecte en la fase 6).
// Decidido por el titular el 16-dic-2026: gratis, documentos sueltos (1, 3 o 5), Pro
// y Pro con planos, con precio de lanzamiento para los primeros suscriptores.

import { features } from "./sitio";

export type PlanId = "free" | "packs" | "pro" | "proPlanos";

export interface PlanPrice {
  /** Precio al mes en euros, IVA incluido (o el pago único del pack). */
  monthly: number;
  /** Precio al año en euros, IVA incluido. Sin valor si no hay pago anual. */
  yearly?: number;
}

export interface PackOption {
  /** Boletines o memorias que incluye. */
  documents: number;
  /** Precio en euros, IVA incluido, pago único. */
  price: number;
}

export interface Plan {
  id: PlanId;
  name: string;
  /** Precio normal. */
  price: PlanPrice;
  /** Precio de lanzamiento, mientras `launchOffer.active` sea true. */
  launchPrice?: PlanPrice;
  /** Texto que acompaña al precio: "pago único", "al mes"... */
  period: string;
  summary: string;
  /** Lo principal que incluye (se marca con ✓ en la tarjeta). */
  includes: string[];
  /** Lo principal que NO incluye (se marca con ✕ en la tarjeta). */
  excludes: string[];
  /** Opciones de compra sin suscripción (solo documentos sueltos). */
  packOptions?: PackOption[];
  /** Plan que se destaca visualmente en la comparativa. */
  highlighted?: boolean;
  /** Los planes de pago no se pueden contratar hasta conectar Stripe (fase 6). */
  paid: boolean;
}

/** Límite de uso razonable de documentos en los planes Pro. */
export const PRO_MONTHLY_DOCUMENT_LIMIT = 200;

/** Boletines o memorias al mes en el plan gratuito. */
export const FREE_MONTHLY_DOCUMENTS = 2;

/** Proyectos que se pueden guardar en el plan gratuito. */
export const FREE_PROJECT_LIMIT = 3;

/** Proyectos que puede guardar quien ha comprado documentos sueltos. */
export const PACK_PROJECT_LIMIT = 5;

/**
 * Promoción de lanzamiento: los primeros suscriptores pagan menos mientras
 * sigan suscritos. Es una promesa: si se cambia, hay que respetarla a quien
 * ya la tenga. Para quitarla de la web, `active: false`.
 */
export const launchOffer = {
  active: true,
  /** Plazas con precio de lanzamiento. */
  seats: 100,
  label: "Precio de lanzamiento",
  description:
    "Para los 100 primeros suscriptores de Pro o Pro con planos. Mantienes ese precio mientras sigas suscrito, aunque después suba.",
} as const;

export const plans: Plan[] = [
  {
    id: "free",
    name: "Gratis",
    price: { monthly: 0 },
    period: "para siempre",
    summary: "Para estudiantes y para quien calcula de vez en cuando.",
    includes: [
      "Todas las calculadoras, sin registro",
      `${FREE_MONTHLY_DOCUMENTS} boletines o memorias al mes`,
      "Ver tu plano en 3D (1 plano)",
    ],
    excludes: ["Tu logo en los documentos", "Guardar presupuestos, actas y partes en tu cuenta"],
    paid: false,
  },
  {
    id: "packs",
    name: "Documentos sueltos",
    price: { monthly: 3.9 },
    period: "pago único",
    summary: "Para quien tiene pocas obras al año y no quiere cuotas.",
    packOptions: [
      { documents: 1, price: 3.9 },
      { documents: 3, price: 6.9 },
      { documents: 5, price: 9.9 },
    ],
    includes: ["Boletines o memorias con tu logo", "Sin caducidad", "Sin suscripción"],
    excludes: ["Planos completos"],
    paid: true,
  },
  {
    id: "pro",
    name: "Pro",
    price: { monthly: 14.9, yearly: 149 },
    launchPrice: { monthly: 9.9, yearly: 99 },
    period: "al mes",
    summary: "Para el autónomo que documenta todas sus obras.",
    includes: [
      `Boletines y memorias: hasta ${PRO_MONTHLY_DOCUMENT_LIMIT} obras nuevas al mes`,
      "Tu logo y sin marca de InstalaCalc",
      "Presupuestos, actas de pruebas y partes",
      "Agenda con avisos de inspección por correo",
    ],
    excludes: ["Planos completos"],
    highlighted: true,
    paid: true,
  },
  {
    id: "proPlanos",
    name: "Pro con planos",
    price: { monthly: 24.9, yearly: 249 },
    launchPrice: { monthly: 16.9, yearly: 169 },
    period: "al mes",
    summary: "Para quien recibe planos y presupuesta obras grandes.",
    includes: [
      "Todo lo de Pro",
      "Planos DXF y PDF sin límite: 3D y metros de cable",
      "Edificios por plantas y teleco",
      "Del plano a la memoria, el boletín y el presupuesto",
    ],
    excludes: [],
    paid: true,
  },
];

/** Valor de una celda de la comparativa: sí, no o un texto corto. */
export type FeatureValue = boolean | string;

export interface FeatureRow {
  label: string;
  values: Record<PlanId, FeatureValue>;
  /**
   * Aún no está construido: la tabla lo marca «Próximamente» para no darlo por
   * incluido. Se quita al terminarlo.
   */
  upcoming?: boolean;
}

export interface FeatureGroup {
  title: string;
  rows: FeatureRow[];
}

/** Comparativa completa de la página de precios: qué incluye cada plan. */
export const featureGroups: FeatureGroup[] = [
  {
    title: "Calculadoras",
    rows: [
      {
        label: "Calculadoras eléctricas y de teleco con el paso a paso",
        values: { free: true, packs: true, pro: true, proPlanos: true },
      },
      {
        label: "Etiquetas del cuadro y bloques DXF",
        values: { free: true, packs: true, pro: true, proPlanos: true },
      },
      {
        label: "Montar y comprobar el cuadro, con su esquema y en 3D",
        values: { free: true, packs: true, pro: true, proPlanos: true },
      },
      {
        label: "Informe PDF del cálculo",
        values: { free: "Con marca", packs: "Con tu logo", pro: "Con tu logo", proPlanos: "Con tu logo" },
        upcoming: !features.reports,
      },
    ],
  },
  {
    title: "Papeleo",
    rows: [
      {
        label: "Boletín (CIE) y memoria técnica (MTD)",
        values: {
          free: `${FREE_MONTHLY_DOCUMENTS} al mes`,
          packs: "1, 3 o 5, sin caducidad",
          pro: `Hasta ${PRO_MONTHLY_DOCUMENT_LIMIT} al mes`,
          proPlanos: `Hasta ${PRO_MONTHLY_DOCUMENT_LIMIT} al mes`,
        },
      },
      {
        label: "Presupuestos, actas de pruebas y partes",
        values: { free: "En este dispositivo", packs: "En tu cuenta, los de esas obras", pro: "En tu cuenta", proPlanos: "En tu cuenta" },
      },
      {
        label: "Catálogo de material, tarifas y margen",
        values: { free: "En este dispositivo", packs: "En este dispositivo", pro: "En tu cuenta", proPlanos: "En tu cuenta" },
      },
      {
        label: "Tu logo y sin marca de InstalaCalc",
        values: { free: false, packs: "En las obras pagadas", pro: true, proPlanos: true },
      },
    ],
  },
  {
    title: "Organización",
    rows: [
      {
        label: "Proyectos guardados",
        values: { free: String(FREE_PROJECT_LIMIT), packs: String(PACK_PROJECT_LIMIT), pro: "Sin límite", proPlanos: "Sin límite" },
      },
      {
        label: "Agenda de clientes e inspecciones",
        values: { free: "En este dispositivo", packs: "En este dispositivo", pro: true, proPlanos: true },
      },
      {
        label: "Avisos por correo y en todos tus dispositivos",
        values: { free: false, packs: false, pro: true, proPlanos: true },
      },
    ],
  },
  {
    title: "Planos",
    rows: [
      {
        label: "Dibujar o calcar un plano, y sacarlo en PDF y en DXF",
        values: { free: true, packs: true, pro: true, proPlanos: true },
      },
      {
        label: "Abrir un plano tuyo (DXF, PDF o dibujado) y verlo en 3D",
        values: { free: "1 plano", packs: "1 plano", pro: "1 plano", proPlanos: "Sin límite" },
      },
      {
        label: "Metros de tubo y cable, caída de tensión, edificios por plantas y teleco",
        values: { free: false, packs: false, pro: false, proPlanos: true },
      },
      {
        label: "Corregir a mano puntos, estancias y circuitos",
        values: { free: false, packs: false, pro: false, proPlanos: true },
      },
      {
        // Se guardan las correcciones y los ajustes, no el archivo (lib/planos/en-cuenta.ts).
        label: "Guardar en tu cuenta las correcciones de cada plano",
        values: { free: false, packs: false, pro: false, proPlanos: true },
      },
      {
        label: "Pasar lo medido y el croquis a la memoria, el boletín y el presupuesto",
        values: { free: false, packs: false, pro: false, proPlanos: true },
      },
    ],
  },
];

/** Precio que se cobra hoy: el de lanzamiento si la promoción sigue activa. */
export function currentPrice(plan: Plan): PlanPrice {
  return launchOffer.active && plan.launchPrice ? plan.launchPrice : plan.price;
}
