"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Calculator, Menu, X, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { AccountLink } from "./account-link";
import { LoadLine } from "./load-line";
import { Logo } from "./logo";
import { pulseLogoContact } from "./logo-contact";
import { isNavItemActive, mainNav } from "./nav";
import { ObraToggle } from "./obra-toggle";
import { ThemeToggle } from "./theme-toggle";

/**
 * Cabecera fija con fondo translúcido desenfocado.
 * En móvil, el menú desplegable mantiene todas las secciones a la vista.
 * En escritorio (desde 1024 px) es una sola fila que al hacer scroll se
 * compacta usando solo `transform` (el hueco que ocupa no cambia, así el
 * contenido de debajo no salta).
 *
 */
export function SiteHeader() {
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
          <AccountLink />
          <button type="button" popoverTarget="menu-movil" aria-label="Abrir menú" className="grid size-12 place-items-center rounded-control hover:bg-muted">
            <Menu aria-hidden />
          </button>
        </div>
      </div>

      <div ref={menuRef} popover="auto" id="menu-movil"
        className="fixed inset-auto top-2 right-2 m-0 max-h-[calc(100dvh-1rem)] w-[min(22rem,calc(100vw-1rem))] overflow-auto rounded-2xl border border-border bg-card p-4 text-foreground shadow-raised backdrop:bg-black/50 lg:hidden">
        <div className="flex items-center justify-between">
          <span className="label-instrument text-muted-foreground">Menú</span>
          <button type="button" popoverTarget="menu-movil" popoverTargetAction="hide" aria-label="Cerrar menú" className="grid size-12 place-items-center rounded-control hover:bg-muted">
            <X aria-hidden />
          </button>
        </div>
        <nav aria-label="Principal">
          {[...mainNav, { href: "/proyectos", label: "Mis proyectos" }, { href: "/guardados", label: "Cálculos guardados" }].map(item => (
            <Link key={item.href} href={item.href} aria-current={isNavItemActive(item, pathname) ? "page" : undefined}
              onClick={() => menuRef.current?.hidePopover()}
              className="flex min-h-12 items-center justify-between rounded-control px-3 font-medium hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground">
              {item.label}<ArrowUpRight aria-hidden className="size-4" />
            </Link>
          ))}
        </nav>
        <div className="mt-3 flex items-center justify-between border-t border-border pt-3 pl-3">
          Modo obra <ObraToggle />
        </div>
      </div>
      <LoadLine compact={compact} />
    </header>
  );
}
