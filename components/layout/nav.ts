// Enlaces del menú principal. "Entrar" se añadirá con las cuentas (fase 5).
// Primero las herramientas que más tiempo ahorran (planos y documentos).
// Acta, partes, agenda y guardados están en /en-la-obra y en el pie.
// Las calculadoras llevan el icono de calculadora y la palabra «Cálculo» para
// que se sepa que son para calcular. En el móvil salen en una barra que se
// desliza de lado, con los mismos nombres que en escritorio.
export interface NavItem {
  href: string;
  label: string;
  /** Enlace a un módulo de calculadoras. */
  calculator?: boolean;
}

export const mainNav: readonly NavItem[] = [
  { href: "/planos", label: "Planos" },
  { href: "/documentos", label: "Memorias" },
  { href: "/electricidad", label: "Cálculo eléctrico", calculator: true },
  { href: "/ict", label: "Cálculo ICT", calculator: true },
  { href: "/en-la-obra", label: "En la obra" },
  { href: "/precios", label: "Precios" },
];
