import Link from "next/link";
import { DISCLAIMER, siteConfig } from "@/config/sitio";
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
      { href: "/presupuesto", label: "Presupuesto" },
      { href: "/acta-pruebas", label: "Acta de pruebas" },
      { href: "/partes", label: "Partes de trabajo" },
      { href: "/agenda", label: "Agenda" },
      { href: "/en-la-obra", label: "Más herramientas de obra" },
      { href: "/guardados", label: "Cálculos guardados" },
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
      { href: "/quienes-somos", label: "Quiénes somos" },
      { href: "/privacidad", label: "Privacidad" },
    ],
  },
  // Las páginas legales (aviso legal, privacidad, cookies y condiciones) se
  // enlazarán aquí en la fase 4, antes de publicar.
];

export function SiteFooter() {
  return (
    // El pie es una pantalla oscura en los dos temas: lleva data-theme="dark"
    // para que dentro valgan los colores del modo oscuro y el logo invertido.
    <footer data-theme="dark" className="mt-auto border-t border-display-line bg-display text-foreground">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{siteConfig.tagline}.</p>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Sin publicidad ni venta de datos.</p>
        </div>

        {footerLinks.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="label-instrument text-muted-foreground">{group.title}</h2>
            <ul className="mt-2 grid">
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="flex min-h-12 items-center text-[0.9375rem] text-foreground underline-offset-4 hover:underline"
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
            {NORMATIVE_REVIEWED_AT
              ? `Datos normativos revisados el ${formatReviewDate(NORMATIVE_REVIEWED_AT)}`
              : "Datos normativos pendientes de revisión"}
          </p>
        </div>
      </div>
    </footer>
  );
}
