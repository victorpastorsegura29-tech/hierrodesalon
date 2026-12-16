// Datos generales del sitio. El nombre y el dominio se cambian SOLO aquí.

export const siteConfig = {
  /** Nombre comercial (provisional). */
  name: "InstalaCalc",
  /** Frase corta que acompaña al nombre en títulos y pie. */
  tagline: "Planos, memorias y cálculos para instaladores eléctricos y de telecomunicaciones",
  /** Titular de la portada. */
  headline: "Del plano a la memoria técnica, sin pelearte con el papeleo",
  description:
    "Medición de cable sobre plano, memoria técnica y boletín, presupuestos y calculadoras gratuitas para instaladores eléctricos y de telecomunicaciones en España, con la referencia al REBT y al reglamento de ICT.",
  /** Dirección pública de la web, sin barra final. */
  url: "https://instalacalc.es",
  locale: "es-ES",
} as const;

/**
 * Interruptores de las partes que aún no están construidas. Mientras estén en
 * `false`, la web lo dice claramente ("Próximamente") en lugar de prometer
 * algo que todavía no funciona. Se activan al terminar cada fase.
 */
export const features = {
  /** Cuentas y proyectos guardados (fase 5). */
  accounts: false,
  /** Informes PDF y pagos con Stripe (fase 6). */
  reports: false,
  payments: false,
} as const;

/** Texto fijo de responsabilidad que acompaña a cada resultado y a cada PDF. */
export const DISCLAIMER =
  "Herramienta de ayuda. La responsabilidad del diseño es del instalador autorizado o del técnico competente.";
