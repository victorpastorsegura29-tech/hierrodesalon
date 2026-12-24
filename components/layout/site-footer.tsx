import Link from "next/link";
import { DISCLAIMER, siteConfig } from "@/config/sitio";
import { WITHDRAW_LABEL, WITHDRAW_PATH } from "@/lib/desistir/datos";
import { NORMATIVE_REVIEWED_AT } from "@/lib/normativa/version";
import { Logo } from "./logo";

/** Fecha AAAA-MM-DD → "13 de diciembre de 2026" (sin depender de la zona horaria). */
function formatReviewDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

const footerLinks = [
  {
    title: "Herramientas",
    links: [
      { href: "/planos", label: "Planos y metros de cable" },
      { href: "/documentos", label: "Memoria y boletín" },
      { href: "/proyectos", label: "Mis proyectos" },
      { href: "/presupuesto", label: "Presupuesto" },
      { href: "/cuadro", label: "Cuadro eléctrico" },
      { href: "/acta-pruebas", label: "Acta de pruebas" },
      { href: "/partes", label: "Partes de trabajo" },
      { href: "/agenda", label: "Agenda" },
      { href: "/en-la-obra", label: "Más herramientas de obra" },
      { href: "/guardados", label: "Cálculos guardados" },
      { href: "/copia", label: "Copia de lo guardado" },
    ],
  },
  {
    title: "Calculadoras",
    links: [
      { href: "/calculadoras", label: "Todas las calculadoras" },
      { href: "/electricidad", label: "Electricidad (REBT)" },
      { href: "/ict", label: "Telecomunicaciones (ICT)" },
      { href: "/guias", label: "Guías para instaladores" },
    ],
  },
  {
    title: "Producto",
    links: [
      { href: "/precios", label: "Precios" },
      { href: "/instalar", label: "Instalar la app (sin cobertura)" },
      { href: "/preguntas-frecuentes", label: "Preguntas frecuentes" },
      { href: "/novedades", label: "Novedades" },
      { href: "/contacto", label: "Contacto" },
      { href: "/quienes-somos", label: "Quiénes somos" },
      { href: "/privacidad", label: "Privacidad" },
      { href: "/aviso-legal", label: "Aviso legal" },
      { href: "/condiciones", label: "Condiciones de compra" },
      // Lo pide el artículo 106 bis de la ley de consumidores: siempre a la vista, con este texto.
      { href: WITHDRAW_PATH, label: WITHDRAW_LABEL },
    ],
  },
];

export function SiteFooter() {
  return (
    // El pie es una pantalla oscura en los dos temas: lleva data-theme="dark"
    // para que dentro valgan los colores del modo oscuro y el logo invertido.
    <footer data-theme="dark" className="mt-auto border-t border-display-line bg-display text-foreground">
      {/* En el móvil, los enlaces en dos columnas; la primera, la más larga, ocupa el alto de las otras dos */}
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-8 px-4 py-10 sm:gap-10 sm:px-6 sm:py-12 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="col-span-2 max-w-sm lg:col-span-1">
          <Logo />
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{siteConfig.tagline}.</p>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Sin publicidad ni venta de datos.</p>
        </div>

        {footerLinks.map((group) => (
          <nav key={group.title} aria-label={group.title} className="max-lg:first-of-type:row-span-2">
            <h2 className="panel-title">{group.title}</h2>
            <ul className="mt-2 grid">
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="flex min-h-11 items-center text-sm text-foreground sm:min-h-12 sm:text-[0.9375rem] underline-offset-4 hover:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className="border-t border-display-line">
        <div className="mx-auto grid max-w-6xl gap-3 px-4 py-6 text-xs leading-relaxed text-muted-foreground sm:px-6 md:grid-cols-[1fr_auto] md:items-end md:gap-8">
          <p className="max-w-2xl">{DISCLAIMER}</p>
          <p className="font-mono">
            {NORMATIVE_REVIEWED_AT ? (
              `Datos normativos revisados el ${formatReviewDate(NORMATIVE_REVIEWED_AT)}`
            ) : (
              <>
                Datos del REBT y la ICT contrastados con el BOE ·{" "}
                <Link href="/preguntas-frecuentes#norma" className="underline underline-offset-4 hover:text-foreground">
                  qué falta por comprobar
                </Link>
              </>
            )}
          </p>
        </div>
      </div>
    </footer>
  );
}
