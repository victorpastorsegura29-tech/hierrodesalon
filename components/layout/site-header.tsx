"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Calculator, Menu, X, ArrowUpRight, ClipboardCheck, ClipboardList, Pin, FileText, HardHat, CalendarDays, LayoutGrid, Receipt, Ruler } from "lucide-react";
import { cn } from "@/lib/utils";
import { AccountLink } from "./account-link";
import { LoadLine } from "./load-line";
import { Logo } from "./logo";
import { pulseLogoContact } from "./logo-contact";
import { isNavItemActive, mainNav } from "./nav";
import { useObraMode } from "./obra-mode";
import { ObraToggle } from "./obra-toggle";
import { ThemeToggle } from "./theme-toggle";

const fieldTools = [
  { href: "/en-la-obra", label: "En la obra", icon: HardHat },
  { href: "/calculadoras", label: "Calculadoras", icon: Calculator, alsoActiveOn: ["/electricidad", "/ict"] },
  { href: "/planos", label: "Planos", icon: Ruler },
  { href: "/cuadro", label: "Cuadros", icon: LayoutGrid },
  { href: "/documentos", label: "Memorias", icon: FileText },
  { href: "/presupuesto", label: "Presupuestos", icon: Receipt },
  { href: "/acta-pruebas", label: "Actas", icon: ClipboardCheck },
  { href: "/partes", label: "Partes", icon: ClipboardList },
  { href: "/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/guardados", label: "Guardados", icon: Pin },
];

const mobileNav = [...mainNav, { href: "/proyectos", label: "Mis proyectos" }, { href: "/guardados", label: "Cálculos guardados" }];

/**
 * Cabecera fija con fondo translúcido desenfocado.
 * En móvil, el menú desplegable mantiene todas las secciones a la vista.
 * En escritorio (desde 1024 px) es una sola fila que al hacer scroll se
 * compacta usando solo `transform` (el hueco que ocupa no cambia, así el
 * contenido de debajo no salta).
 *
 */
export function SiteHeader() {
  const obra = useObraMode();
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setCompact(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);


  useEffect(() => {
    menuRef.current?.hidePopover?.();
  }, [pathname]);
  return (
    <header
      className="site-header sticky top-0 z-40 h-14 lg:h-16"
      data-compact={compact || undefined}
    >
      {/* Fondo: en escritorio se encoge en vertical al compactar */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 origin-top border-b border-border bg-background/95 backdrop-blur-md transition-transform lg:bg-background/80 duration-300 ease-out",
          compact && "lg:scale-y-[0.8125] lg:shadow-card",
        )}
      />

      <div
        className={cn(
          "relative mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 lg:gap-4 transition-transform duration-300 ease-out sm:px-6 lg:h-16",
          compact && "lg:-translate-y-1.5",
        )}
      >
        <Link
          href="/"
          aria-label="InstalaCalc, ir al inicio"
          className={cn(
            "logo-trigger -ml-1 flex min-h-12 origin-left items-center rounded-control px-1 transition-transform duration-300 ease-out",
            compact && "lg:scale-[0.94]",
          )}
          onClick={() => {
            // Al tocar el logo el contacto se cierra y vuelve a abrir a los 1,1 s
            pulseLogoContact(1100);
          }}
        >
          <Logo className="max-[359px]:gap-1.5 max-[359px]:[&>span]:text-lg" />
        </Link>

        {/* Menú de escritorio */}
        <nav aria-label="Principal" className="hidden items-center gap-0.5 lg:flex xl:gap-1">
          {mainNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isNavItemActive(item, pathname) ? "page" : undefined}
              className={cn(
                "flex min-h-12 items-center gap-1.5 rounded-control px-2.5 text-[0.9375rem] xl:px-3 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                isNavItemActive(item, pathname) && "text-foreground",
              )}
            >
              {item.calculator ? <Calculator aria-hidden className="size-4 shrink-0" /> : null}
              <span
                className={cn(
                  // El enlace de la página abierta lleva un subrayado de tinta de 2 px
                  "relative py-1 after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:bg-foreground after:transition-transform after:duration-200 after:ease-out",
                  isNavItemActive(item, pathname) && "after:scale-x-100",
                )}
              >
                {item.label}
              </span>
            </Link>
          ))}
          <span aria-hidden className="mx-1 h-6 w-px bg-border" />
          <ObraToggle />
          <ThemeToggle />
          <AccountLink className="ml-1" />
        </nav>

        <div className="-mr-2 flex items-center lg:hidden">
          <ThemeToggle />
          <AccountLink className="obra-mobile-account" />
          <button type="button" popoverTarget="menu-movil" aria-label="Abrir menú" title={obra ? "Modo obra activado" : undefined} className={cn("grid size-12 place-items-center rounded-control hover:bg-muted", obra && "bg-accent text-accent-foreground hover:bg-accent-hover")}>
            {obra ? <HardHat aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
      </div>

      <div ref={menuRef} popover="auto" id="menu-movil"
        className="fixed inset-auto top-2 right-2 m-0 max-h-[calc(100dvh-1rem)] w-[min(22rem,calc(100vw-1rem))] overflow-auto rounded-2xl border border-border bg-card p-4 text-foreground shadow-raised backdrop:bg-black/50 lg:hidden">
        <div className="flex items-center justify-between">
          <span className="label-instrument mr-auto text-muted-foreground">Menú</span>
          <button type="button" popoverTarget="menu-movil" popoverTargetAction="hide" aria-label="Cerrar menú" className="grid size-12 place-items-center rounded-control hover:bg-muted">
            <X aria-hidden />
          </button>
        </div>
        <ObraToggle labeled className="mb-3" />
        {obra && (
          <nav aria-label="Accesos rápidos de obra" className="mb-4">
            <ul className="grid grid-cols-2 gap-2">
              {fieldTools.map(({ icon: Icon, ...item }) => (
                <li key={item.href}>
                  <Link href={item.href} aria-current={isNavItemActive(item, pathname) ? "page" : undefined}
                    onClick={() => menuRef.current?.hidePopover()}
                    className="flex min-h-14 min-w-0 items-center gap-2 rounded-control border border-border px-2 py-2 text-sm leading-tight font-semibold hover:bg-muted aria-[current=page]:border-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground">
                    <Icon aria-hidden className="size-5 shrink-0" />
                    <span className="min-w-0 break-words">{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <nav aria-label="Principal">
          {mobileNav.filter(item => !obra || !fieldTools.some(tool => tool.href === item.href)).map(item => (
            <Link key={item.href} href={item.href} aria-current={isNavItemActive(item, pathname) ? "page" : undefined}
              onClick={() => menuRef.current?.hidePopover()}
              className="flex min-h-12 items-center justify-between rounded-control px-3 font-medium hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground">
              {item.label}<ArrowUpRight aria-hidden className="size-4" />
            </Link>
          ))}
        </nav>
      </div>
      <LoadLine compact={compact} />
    </header>
  );
}
