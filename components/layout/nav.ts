// Enlaces del menú principal. "Entrar" se añadirá con las cuentas (fase 5).
// Primero las herramientas que más tiempo ahorran (planos y documentos).
// Acta, partes, agenda y guardados están en la portada («En la obra») y en el pie.
// Las calculadoras llevan el icono de calculadora y la palabra «Cálculo» para
// que se sepa que son para calcular; en el menú del móvil, con su norma.
export interface NavItem {
  href: string;
  label: string;
  /** Nombre algo más largo para el menú del móvil, donde cabe. */
  mobileLabel?: string;
  /** Enlace a un módulo de calculadoras. */
  calculator?: boolean;
}

export const mainNav: readonly NavItem[] = [
  { href: "/planos", label: "Planos" },
  { href: "/documentos", label: "Memorias" },
  { href: "/electricidad", label: "Cálculo eléctrico", mobileLabel: "Cálculo eléctrico (REBT)", calculator: true },
  { href: "/ict", label: "Cálculo ICT", mobileLabel: "Cálculo de teleco (ICT)", calculator: true },
  { href: "/#en-la-obra", label: "En la obra" },
  { href: "/precios", label: "Precios" },
];
