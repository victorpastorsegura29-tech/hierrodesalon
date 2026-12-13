// Planes y precios. Los importes llevan el IVA incluido y son una propuesta
// de partida: se cambian SOLO en este archivo (y en Stripe cuando se conecte).

export type PlanId = "free" | "pack5" | "proMonthly" | "proYearly";

export interface Plan {
  id: PlanId;
  name: string;
  /** Precio en euros, IVA incluido. */
  price: number;
  /** Texto que acompaña al precio: "pago único", "al mes"... */
  period: string;
  summary: string;
  features: string[];
  /** Plan que se destaca visualmente en la comparativa. */
  highlighted?: boolean;
  /** Los planes de pago no se pueden contratar hasta conectar Stripe (fase 6). */
  paid: boolean;
}

/** Límite de uso razonable de informes en los planes Pro. */
export const PRO_MONTHLY_REPORT_LIMIT = 200;

/** Proyectos que se pueden guardar en el plan gratuito. */
export const FREE_PROJECT_LIMIT = 3;

export const plans: Plan[] = [
  {
    id: "free",
    name: "Gratis",
    price: 0,
    period: "para siempre",
    summary: "Todas las calculadoras, sin registro.",
    features: [
      "Todas las calculadoras con el cálculo paso a paso",
      `${FREE_PROJECT_LIMIT} proyectos guardados`,
      "1 informe PDF de regalo al registrarte (con marca de InstalaCalc)",
    ],
    paid: false,
  },
  {
    id: "pack5",
    name: "Pack 5 informes",
    price: 9.9,
    period: "pago único",
    summary: "Para quien entrega informes de vez en cuando.",
    features: ["5 informes PDF con tu logo", "Sin caducidad", "Sin suscripción"],
    paid: true,
  },
  {
    id: "proMonthly",
    name: "Pro mensual",
    price: 9.9,
    period: "al mes",
    summary: "Para quien documenta todas sus obras.",
    features: [
      `Informes ilimitados (uso razonable: ${PRO_MONTHLY_REPORT_LIMIT} al mes)`,
      "Proyectos ilimitados",
      "Presupuestos e informe combinado",
      "Sin marca de InstalaCalc en los documentos",
    ],
    highlighted: true,
    paid: true,
  },
  {
    id: "proYearly",
    name: "Pro anual",
    price: 99,
    period: "al año",
    summary: "Lo mismo que Pro mensual, con dos meses gratis.",
    features: ["Todo lo de Pro mensual", "Dos meses gratis frente al pago mensual"],
    paid: true,
  },
];
