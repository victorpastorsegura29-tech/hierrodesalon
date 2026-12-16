"use client";

import { useCallback, useEffect, useId, useState, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Calculator, Menu, UserRound, X } from "lucide-react";
import { features } from "@/config/sitio";
import { cn } from "@/lib/utils";
import { LoadLine } from "./load-line";
import { Logo } from "./logo";
import { pulseLogoContact } from "./logo-contact";
import { mainNav } from "./nav";
import { ObraToggle } from "./obra-toggle";
import { ThemeToggle } from "./theme-toggle";

/**
 * Cabecera fija con fondo translúcido desenfocado. Al hacer scroll se compacta
 * usando solo `transform` (el hueco que ocupa no cambia, así el contenido de
 * debajo no salta).
 */
export function SiteHeader() {
  const pathname = usePathname();
  const menuId = useId();
  const [compact, setCompact] = useState(false);
  // El menú del móvil sale en 160 ms antes de ocultarse: "closing" es ese momento.
  const [menu, setMenu] = useState<"closed" | "open" | "closing">("closed");
  const open = menu === "open";
  const setOpen = useCallback((next: boolean | ((value: boolean) => boolean)) => {
    setMenu((current) => {
      const wasOpen = current === "open";
      const wantOpen = typeof next === "function" ? next(wasOpen) : next;
      if (wantOpen) return "open";
      return wasOpen ? "closing" : current;
    });
  }, []);

  useEffect(() => {
    if (menu !== "closing") return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setMenu((current) => (current === "closing" ? "closed" : current)), reduceMotion ? 0 : 160);
    return () => window.clearTimeout(timer);
  }, [menu]);

  useEffect(() => {
    const onScroll = () => setCompact(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // El menú del móvil se cierra con Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="site-header sticky top-0 z-40 h-16" data-compact={compact || undefined}>
      {/* Fondo: se encoge en vertical al compactar */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 origin-top border-b border-border bg-background/80 backdrop-blur-md transition-transform duration-300 ease-out",
          compact && !open && "scale-y-[0.8125] shadow-card",
        )}
      />

      <div
        className={cn(
          "relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 transition-transform duration-300 ease-out sm:px-6",
          compact && !open && "-translate-y-1.5",
        )}
      >
        <Link
          href="/"
          aria-label="InstalaCalc, ir al inicio"
          className={cn(
            "logo-trigger -ml-1 flex min-h-12 origin-left items-center rounded-control px-1 transition-transform duration-300 ease-out",
            compact && !open && "scale-[0.94]",
          )}
          onClick={() => {
            setOpen(false);
            // Al tocar el logo el contacto se cierra y vuelve a abrir a los 1,1 s
            pulseLogoContact(1100);
          }}
        >
          <Logo />
        </Link>

        {/* Menú de escritorio */}
        <nav aria-label="Principal" className="hidden items-center gap-1 lg:flex">
          {mainNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={cn(
                "flex min-h-12 items-center gap-1.5 rounded-control px-3 text-[0.9375rem] font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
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
          {features.accounts ? (
            <Link
              href="/cuenta"
              aria-label="Tu cuenta"
              title="Tu cuenta"
              aria-current={isActive("/cuenta") ? "page" : undefined}
              className="inline-flex size-12 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <UserRound aria-hidden className="size-5" />
            </Link>
          ) : null}
        </nav>

        {/* Controles del móvil */}
        <div className="flex items-center lg:hidden">
          <ObraToggle />
          <ThemeToggle />
          {features.accounts ? (
            <Link
              href="/cuenta"
              aria-label="Tu cuenta"
              title="Tu cuenta"
              aria-current={isActive("/cuenta") ? "page" : undefined}
              className="inline-flex size-12 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <UserRound aria-hidden className="size-5" />
            </Link>
          ) : null}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? "Cerrar menú" : "Abrir menú"}
            onClick={() => setOpen((value) => !value)}
            className="-mr-2 inline-flex size-12 items-center justify-center rounded-control text-foreground transition-colors hover:bg-muted active:scale-95"
          >
            {open ? <X aria-hidden className="size-6" /> : <Menu aria-hidden className="size-6" />}
          </button>
        </div>
      </div>

      <LoadLine compact={compact && !open} />

      {/* Menú desplegable del móvil */}
      <nav
        id={menuId}
        aria-label="Principal"
        hidden={menu === "closed"}
        className={cn(
          "relative border-b border-border bg-background px-4 pt-1 pb-4 shadow-raised lg:hidden",
          menu === "open" ? "menu-in" : menu === "closing" ? "menu-out" : null,
        )}
      >
        <ul className="grid gap-1">
          {mainNav.map((item, index) => (
            <li
              key={item.href}
              className={cn(menu === "open" && "menu-in")}
              style={{ "--menu-delay": `${index * 30}ms` } as CSSProperties}
            >
              <Link
                href={item.href}
                aria-current={isActive(item.href) ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex min-h-14 items-center gap-2.5 rounded-control px-3 text-lg font-medium text-foreground hover:bg-muted",
                  isActive(item.href) && "bg-muted",
                )}
              >
                {item.calculator ? <Calculator aria-hidden className="size-5 shrink-0 text-muted-foreground" /> : null}
                {item.mobileLabel ?? item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
