"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { mainNav } from "./nav";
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
  const [open, setOpen] = useState(false);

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
  }, [open]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-40 h-16" data-compact={compact || undefined}>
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
          onClick={() => setOpen(false)}
        >
          <Logo />
        </Link>

        {/* Menú de escritorio */}
        <nav aria-label="Principal" className="hidden items-center gap-1 md:flex">
          {mainNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={cn(
                "flex min-h-12 items-center rounded-control px-3.5 text-[0.9375rem] font-medium text-muted-foreground transition-colors hover:text-foreground",
                isActive(item.href) && "text-foreground",
              )}
            >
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
          <ThemeToggle />
        </nav>

        {/* Controles del móvil */}
        <div className="flex items-center md:hidden">
          <ThemeToggle />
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

      {/* Menú desplegable del móvil */}
      <nav
        id={menuId}
        aria-label="Principal"
        hidden={!open}
        className="relative border-b border-border bg-background px-4 pt-1 pb-4 shadow-raised md:hidden"
      >
        <ul className="grid gap-1">
          {mainNav.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive(item.href) ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex min-h-14 items-center rounded-control px-3 text-lg font-medium text-foreground hover:bg-muted",
                  isActive(item.href) && "bg-muted",
                )}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
