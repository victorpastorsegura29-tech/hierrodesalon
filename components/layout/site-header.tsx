"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Calculator } from "lucide-react";
import { cn } from "@/lib/utils";
import { AccountLink } from "./account-link";
import { LoadLine } from "./load-line";
import { Logo } from "./logo";
import { pulseLogoContact } from "./logo-contact";
import { mainNav } from "./nav";
import { ObraToggle } from "./obra-toggle";
import { ThemeToggle } from "./theme-toggle";

/**
 * Cabecera fija con fondo translúcido desenfocado.
 *
 * En escritorio (desde 1024 px) es una sola fila que al hacer scroll se
 * compacta usando solo `transform` (el hueco que ocupa no cambia, así el
 * contenido de debajo no salta).
 *
 * En el móvil y la tableta tiene dos filas: arriba el logo y los botones de
 * modo obra y tema y el acceso a la cuenta; debajo, una barra con todos los apartados que se desliza
 * de lado con el dedo. Al bajar por la página la fila del logo se va con el
 * contenido y la barra se queda pegada arriba (es `sticky` con `top`
 * negativo, sin JavaScript), así los apartados están siempre a un toque.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setCompact(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  // En la barra del móvil, el apartado abierto se coloca a la vista (centrado
  // si se puede) al llegar a una página. Se mueve solo la barra, no la página.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const active = bar.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) {
      bar.scrollTo({ left: 0 });
      return;
    }
    const target = active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bar.scrollTo({ left: Math.max(0, target), behavior: reduceMotion ? "auto" : "smooth" });
  }, [pathname]);

  return (
    <header
      className="site-header sticky top-[-3.5rem] z-40 h-[6.5rem] lg:top-0 lg:h-16"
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
          <Logo />
        </Link>

        {/* Menú de escritorio */}
        <nav aria-label="Principal" className="hidden items-center gap-0.5 lg:flex xl:gap-1">
          {mainNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={cn(
                "flex min-h-12 items-center gap-1.5 rounded-control px-2.5 text-[0.9375rem] xl:px-3 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                isActive(item.href) && "text-foreground",
              )}
            >
              {item.calculator ? <Calculator aria-hidden className="size-4 shrink-0" /> : null}
              <span
                className={cn(
                  // El enlace de la página abierta lleva un subrayado de tinta de 2 px
                  "relative py-1 after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:bg-foreground after:transition-transform after:duration-200 after:ease-out",
                  isActive(item.href) && "after:scale-x-100",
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

        {/* Controles del móvil */}
        <div className="-mr-2 flex items-center lg:hidden">
          <ObraToggle />
          <ThemeToggle />
          <AccountLink />
        </div>
      </div>

      {/* Barra de apartados del móvil: se desliza de lado. Los bordes se
          difuminan para que se note que hay más a los lados. */}
      <nav aria-label="Principal" className="relative lg:hidden">
        <div
          ref={barRef}
          className="nav-bar flex h-12 items-center gap-1.5 overflow-x-auto overscroll-x-contain px-4 sm:px-6"
        >
          {mainNav.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[0.9375rem] font-medium whitespace-nowrap transition-colors active:scale-[0.97]",
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-foreground hover:border-foreground",
                )}
              >
                {item.calculator ? <Calculator aria-hidden className="size-4 shrink-0" /> : null}
                {item.label}
              </Link>
            );
          })}
          {/* Hueco al final para que el último no quede bajo el difuminado */}
          <span aria-hidden className="w-2 shrink-0" />
        </div>
      </nav>

      <LoadLine compact={compact} />
    </header>
  );
}
