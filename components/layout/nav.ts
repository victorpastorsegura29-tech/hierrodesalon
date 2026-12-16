// Enlaces del menú principal. "Entrar" se añadirá con las cuentas (fase 5).
// Primero las herramientas que más tiempo ahorran (planos y documentos).
// Acta, partes, agenda y guardados están en la portada («En la obra») y en el pie.
export const mainNav = [
  { href: "/planos", label: "Planos" },
  { href: "/documentos", label: "Memorias" },
  { href: "/electricidad", label: "Electricidad" },
  { href: "/ict", label: "ICT" },
  { href: "/#en-la-obra", label: "En la obra" },
  { href: "/precios", label: "Precios" },
] as const;
