// Datos generales del sitio. El nombre y el dominio se cambian SOLO aquí.

export const siteConfig = {
  /** Nombre comercial (provisional). */
  name: "InstalaCalc",
  /** Frase corta que acompaña al nombre en títulos y pie. */
  tagline: "Planos, memorias y cálculos para instaladores eléctricos y de telecomunicaciones",
  /** Titular de la portada. */
  headline: "Del plano a la memoria técnica, sin pelearte con el papeleo",
  description:
    "Mide el cable sobre el plano y saca la memoria técnica, el boletín y el presupuesto. Calculadoras REBT e ICT gratis para instaladores de toda España.",
  /** Dirección pública de la web, sin barra final. */
  url: "https://instalacalc.es",
  locale: "es-ES",
} as const;

/**
 * Titular de la web: quien responde de los datos (RGPD) y cómo contactarle.
 * Mientras falte algo, la página de privacidad lo marca como pendiente.
 */
export const owner = {
  /** Nombre y apellidos del titular. */
  name: "Víctor Pastor Segura" as string | null,
  /** Correo de contacto (reenvía al titular con Cloudflare Email Routing). */
  contactEmail: "dudas@instalacalc.es" as string | null,
  /** NIF del titular (sale en el aviso legal, lo exige la LSSI). */
  nif: "23944731Y" as string | null,
  /** Domicilio del titular para el aviso legal (calle, número, CP, localidad y provincia). */
  address: "Calle Comandante Martí, 6, puerta 6, 46135 Albalat dels Sorells (Valencia)" as string | null,
};

/**
 * Título del titular, para Quiénes somos y las guías. Es formación, no una
 * habilitación: no escribir «instalador habilitado» ni «revisión independiente».
 * El superior no se pone como título hasta que lo tenga.
 */
export const ownerTraining = {
  title: "Instalaciones Eléctricas y Automáticas",
  studying: "Sistemas Electrotécnicos y Automatizados",
  /** Título y su relación con el carné de baja tensión (disposición adicional tercera, apartado 4). */
  source: { label: "Real Decreto 177/2008", href: "https://www.boe.es/buscar/doc.php?id=BOE-A-2008-3957" },
} as const;

/**
 * Quien desarrolla la web con el titular. Mientras falte el nombre o la
 * situación de los estudios, Quiénes somos no lo menciona: no rellenar a ojo.
 */
export const developer = {
  name: "Josep" as string | null,
  studies: "Desarrollo de Aplicaciones Web (DAW)",
  /** "estudia" si lo está cursando; "titulado" si ya tiene el título. */
  status: "titulado" as "estudia" | "titulado" | null,
};

/**
 * Interruptores de las partes que aún no están construidas. Mientras estén en
 * `false`, la web lo dice claramente ("Próximamente") en lugar de prometer
 * algo que todavía no funciona. Se activan al terminar cada fase.
 */
export const features = {
  /** Cuentas y proyectos guardados (fase 5). */
  accounts: true,
  /** Informes PDF de las calculadoras, con código de verificación (lib/informes). */
  reports: true,
  /**
   * Pagos con Stripe. Encendido el 17-dic-2026 con el visto bueno del titular
   * (cobros reales). Con false se ocultan los botones, no se aplican los límites
   * del plan y /api/pagos/crear no cobra.
   */
  payments: true,
} as const;

/** Texto fijo de responsabilidad que acompaña a cada resultado y a cada PDF. */
export const DISCLAIMER =
  "Herramienta de ayuda. La responsabilidad del diseño es del instalador autorizado o del técnico competente.";
