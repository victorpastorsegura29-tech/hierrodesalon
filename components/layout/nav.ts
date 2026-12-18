// Enlaces del menú principal.
// Primero las herramientas que más tiempo ahorran (planos, memorias y
// presupuestos). Acta, partes, agenda y guardados están en /en-la-obra y en
// el pie.
// Las calculadoras van juntas en un solo apartado (/calculadoras): dentro se
// elige entre las eléctricas (/electricidad) y las de teleco (/ict). Llevan el
// icono de calculadora para que se sepa que son para calcular. En el móvil
// salen en una barra que se desliza de lado, con los mismos nombres que en
// escritorio.
export interface NavItem {
  href: string;
  label: string;
  /** Enlace a las calculadoras (lleva el icono de calculadora). */
  calculator?: boolean;
  /** Otras rutas que cuentan como este apartado abierto. */
  alsoActiveOn?: readonly string[];
}

export const mainNav: readonly NavItem[] = [
  { href: "/planos", label: "Planos" },
  { href: "/documentos", label: "Memorias" },
  { href: "/presupuesto", label: "Presupuestos" },
  { href: "/calculadoras", label: "Calculadoras", calculator: true, alsoActiveOn: ["/electricidad", "/ict"] },
  { href: "/en-la-obra", label: "En la obra" },
  { href: "/precios", label: "Precios" },
];

/** `true` si la página abierta (`pathname`) pertenece al apartado `item`. */
export function isNavItemActive(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.alsoActiveOn ?? [])].some(
    (href) => pathname === href || pathname.startsWith(`${href}/`),
  );
}
